<?php
namespace addon\six_reconcile\service;

use app\common\model\{OrderItemModel, UpstreamOrderModel, TaskModel};
use InvalidArgumentException;

final class Report
{
    const LIMIT = 5000;

    private static function day($value)
    {
        if (!is_string($value) || !preg_match('/^20\d\d-\d\d-\d\d$/D', $value) ||
            date('Y-m-d', strtotime($value)) !== $value) {
            throw new InvalidArgumentException('请选择有效的起止日期');
        }
        return strtotime($value);
    }

    public static function read(array $params)
    {
        $start = self::day($params['start'] ?? date('Y-m-d', strtotime('-6 days')));
        $end = strtotime('+1 day', self::day($params['end'] ?? date('Y-m-d')));
        if ($start >= $end || $end > strtotime('+31 days', $start)) {
            throw new InvalidArgumentException('每次请选择连续 1 至 31 天');
        }
        $bounds = [$start, $end-1];
        // One row per procurement record, including those without a corresponding line.
        $purchases = (new UpstreamOrderModel())->alias('u')
            ->join('order o', 'o.id=u.order_id')
            ->leftJoin('host h', 'h.id=u.host_id')
            ->leftJoin('upstream_host m', 'm.host_id=u.host_id AND m.supplier_id=u.supplier_id')
            ->leftJoin('supplier s', 's.id=u.supplier_id')
            ->field('u.id purchase,u.order_id oid,u.host_id hid,u.supplier_id sid,u.operation op,u.state state,u.amount sale,u.profit profit,u.upstream_order_id remote,u.upstream_invoice_id invoice,m.upstream_host_id rid,s.name supplier,s.currency_code currency,o.status payment,o.amount order_total,o.refund_amount refunded,o.is_refund refunding,o.create_time created,h.due_time due,h.status host_status,h.is_delete removed')
            ->where('o.is_recycle',0)->whereBetween('o.create_time',$bounds)
            ->limit(self::LIMIT+1)->select()->toArray();

        // The sales side is independent: a missing purchase must not drop the paid host.
        // Current product / instance routing may have changed since purchase.
        // EXISTS keeps historical lines even after both mappings disappear, without
        // multiplying an order item by the number of procurement attempts.
        $history = (new UpstreamOrderModel())->getTable();
        $items = (new OrderItemModel())->alias('i')
            ->join('order o', 'o.id=i.order_id')
            ->leftJoin('upstream_host m','m.host_id=i.host_id')
            ->leftJoin('upstream_product p','p.product_id=i.product_id AND m.id IS NULL')
            ->leftJoin('host h','h.id=i.host_id')
            ->leftJoin('supplier s','s.id=COALESCE(m.supplier_id,p.supplier_id)')
            ->whereRaw("(m.id IS NOT NULL OR p.id IS NOT NULL OR EXISTS
                (SELECT 1 FROM {$history} hist WHERE hist.order_id=i.order_id AND hist.host_id=i.host_id))")
            ->fieldRaw('i.id item,i.order_id oid,i.host_id hid,i.type kind,COALESCE(m.supplier_id,p.supplier_id) sid,m.upstream_host_id rid,s.name supplier,s.currency_code currency,o.status payment,o.amount order_total,o.refund_amount refunded,o.is_refund refunding,o.create_time created,h.due_time due,h.status host_status,h.is_delete removed')
            ->whereIn('i.type',['host','renew','upgrade'])->where('i.host_id','>',0)
            ->where('o.is_recycle',0)->whereBetween('o.create_time',$bounds)
            ->limit(self::LIMIT+1)->select()->toArray();
        if (max(count($purchases),count($items)) > self::LIMIT) {
            throw new InvalidArgumentException('超过 5000 条，请缩短日期范围，未输出部分结果');
        }

        $lines = [];
        foreach ($items as $item) {
            $key = self::key($item);
            $lines[$key][] = $item;
        }
        $counts = [];
        foreach ($purchases as $p) {
            $key = self::key($p);
            $counts[$key] = ($counts[$key] ?? 0) + 1;
        }
        $rows = [];
        foreach ($purchases as $p) {
            $key = self::key($p);
            $p['multiple_purchases'] = $counts[$key] > 1;
            $p['items'] = count($lines[$key] ?? []);
            $p['kind'] = $lines[$key][0]['kind'] ?? '';
            $rows[] = $p;
        }
        foreach ($lines as $key=>$group) {
            if (!isset($counts[$key])) {
                $rows[] = $group[0] + ['items'=>count($group),'op'=>$group[0]['kind'],'state'=>'missing'];
            }
        }
        if (count($rows) > self::LIMIT) {
            throw new InvalidArgumentException('超过 5000 条，请缩短日期范围');
        }
        $tasks = self::tasks($rows, $start);
        foreach ($rows as &$row) {
            $key = $row['oid'].'/'.$row['hid'];
            $row['task'] = $row['kind']==='renew' ? ($tasks[$key] ?? '') : '';
            foreach (['oid','hid','sid','rid','remote','invoice','purchase'] as $id) {
                $row[$id] = (string)(($row[$id] ?? 0) ?: '');
            }
            $row['due'] = $row['due'] > 0 ? date('Y-m-d', $row['due']) : '';
            $row['created'] = date('Y-m-d', $row['created']);
            $row['removed'] = (bool)$row['removed'];
        }
        unset($row);
        return ['rows'=>$rows, 'currency'=>(string)configuration('currency_code'),
            'start'=>date('Y-m-d',$start), 'end'=>date('Y-m-d',$end-1), 'time'=>date('Y-m-d H:i:s')];
    }

    private static function key($r)
    {
        return $r['oid'].'/'.$r['hid'];
    }

    private static function tasks(array $rows, $start)
    {
        if (!in_array('renew', array_column($rows,'kind'), true)) {
            return [];
        }
        // Renewals can be executed after the selected order period. Never return payloads.
        $result = [];
        $wanted = [];
        foreach ($rows as $row) {
            if ($row['kind']==='renew') $wanted[$row['oid'].'/'.$row['hid']]=true;
        }
        $last = null;
        $count = 0;
        do {
            $query = (new TaskModel())->where('type','addon_renew_batch_renew')
                ->where('create_time','>=',$start)->field('id,status,task_data');
            if ($last !== null) $query->where('id','<',$last);
            $batch = $query->order('id','desc')->limit(250)->select()->toArray();
            $count += count($batch);
            if ($count>20000) {
                throw new InvalidArgumentException('续费任务过多，未能完整核对，请选择更近的起始日');
            }
            foreach ($batch as $task) {
                $last = $task['id'];
                $data = json_decode((string)$task['task_data'], true);
                if (!is_array($data) || !self::validId($data['order_id'] ?? null) ||
                    !self::validId($data['host_id'] ?? null)) continue;
                $key = $data['order_id'].'/'.$data['host_id'];
                if (isset($wanted[$key]) && !isset($result[$key])) $result[$key] = $task['status'];
            }
        } while (count($batch)===250);
        return $result;
    }

    private static function validId($value)
    {
        return (is_int($value) || is_string($value)) && preg_match('/^[1-9][0-9]{0,19}$/D',(string)$value);
    }
}
