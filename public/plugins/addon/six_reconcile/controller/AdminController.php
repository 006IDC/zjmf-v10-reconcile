<?php
namespace addon\six_reconcile\controller;

use app\admin\model\{PluginModel, AuthRuleModel};
use app\event\controller\PluginAdminBaseController;
use addon\six_reconcile\service\Report;

class AdminController extends PluginAdminBaseController
{
    public function report()
    {
        try {
            $uid = get_admin_id();
            if (!$uid || !(new PluginModel())->checkPlugin('SixReconcile','addon') ||
                ($uid !== 1 && !in_array(__METHOD__, (new AuthRuleModel())->getAdminAuthRule($uid), true))) {
                return json(['status'=>403, 'msg'=>'请检查登录、插件状态和全站对账权限']);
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
