<?php
// Run in isolation. No V10 session, customer data or live database required.
namespace app\event\controller {
    class PluginAdminBaseController {
        public $request;
        public function __construct() { $this->request=$this; }
        public function param($key=null,$default=null) { return $key===null ? $GLOBALS['params'] : ($GLOBALS['params'][$key]??$default); }
    }
}
namespace app\admin\model {
    class PluginModel {
        public function checkPlugin($name,$type) { return $GLOBALS['enabled'] && $name==='SixReconcile' && $type==='addon'; }
    }
    class AuthRuleModel {
        public function getAdminAuthRule($id) { return $GLOBALS['rules']; }
    }
}
namespace addon\six_reconcile\service {
    class Report {
        public static function read(array $params) { return \readFixture($params['range']); }
    }
}
namespace {
    use addon\six_reconcile\controller\AdminController;
    $base=__DIR__.'/../public/plugins/addon/six_reconcile/';
    require $base.'controller/AdminController.php';
    function get_admin_id() { return $GLOBALS['uid']; }
    function json($body) {
        return new class($body) {
            public $body, $headers=[];
            public function __construct($body) { $this->body=$body; }
            public function header($headers) { $this->headers=$headers; return $this; }
        };
    }
    function readFixture($value=null) {
        $GLOBALS['calls']++;
        if ($value==='invalid') throw new InvalidArgumentException('invalid');
        if ($GLOBALS['fail']) throw new RuntimeException('PRIVATE_DETAIL');
        return ['value'=>$value];
    }
    function expectStatus($action,$expected) {
        $before=$GLOBALS['calls'];
        $response=(new AdminController())->$action();
        if ($response->body['status']!==$expected || strpos($response->body['msg'],'PRIVATE_DETAIL')!==false ||
            (in_array($expected,[401,404],true) && $GLOBALS['calls']!==$before)) {
            throw new RuntimeException("Unexpected response or unauthorized read on $action ($expected)");
        }
        return $response;
    }
    $calls=0;
    $enabled=true;
    $fail=false;
    $rules=[];
    $params=['range'=>'current','resume'=>'token','hours'=>6];
    foreach ([0,null,'1x',true,-1] as $uid) expectStatus('report',401);
    $uid='1';
    $enabled=false;
    expectStatus('report',404);
    $enabled=true;
    expectStatus('report',200);
    $uid=2;
    expectStatus('report',404);
    $rules=[AdminController::class.'::report'];
    if (expectStatus('report',200)->headers['Cache-Control']!=='private, no-store') throw new RuntimeException('cache');
    $params['range']='invalid';
    expectStatus('report',400);
    $params['range']='current';
    $fail=true;
    expectStatus('report',500);
    echo "PASS six_reconcile admin authentication, disabled plugin, authorization, parameters, internal errors\n";
}
