<?php
namespace addon\six_reconcile\controller;

use app\admin\model\{PluginModel, AuthRuleModel};
use app\event\controller\PluginAdminBaseController;
use addon\six_reconcile\service\Report;

class AdminController extends PluginAdminBaseController
{
    /** 查询授权范围内的上下游对账数据。 */
    public function report()
    {
        try {
            $admin = get_admin_id();
            $uid = filter_var(is_int($admin) || is_string($admin) ? $admin : '', FILTER_VALIDATE_INT);
            if ($uid <= 0) {
                return json(['status'=>401, 'msg'=>'请先登录后台']);
            }
            if (!(new PluginModel())->checkPlugin('SixReconcile','addon') ||
                ($uid !== 1 && !in_array(__METHOD__, (new AuthRuleModel())->getAdminAuthRule($uid), true))) {
                return json(['status'=>404, 'msg'=>'请检查插件状态和全站对账权限']);
            }
            $data = Report::read($this->request->param());
            return json(['status'=>200, 'data'=>$data, 'msg'=>'查询成功'])->header(['Cache-Control'=>'private, no-store']);
        } catch (\InvalidArgumentException $e) {
            return json(['status'=>400, 'msg'=>$e->getMessage()]);
        } catch (\Throwable $e) {
            return json(['status'=>500, 'msg'=>'读取未完成，请确认系统版本和数据表后重试']);
        }
    }
}
