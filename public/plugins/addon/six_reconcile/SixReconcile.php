<?php
namespace addon\six_reconcile;

class SixReconcile extends \app\common\lib\Plugin
{
    public $info = [
        'name' => 'SixReconcile', 'title' => '零零陆上下游对账',
        'author' => '006IDC', 'version' => '1.0.2',
        'description' => '按订单与实例核对采购、续费任务和供应商账单。只读，无需配置上游密钥。',
    ];

    public function install() { return true; }
    public function upgrade() { return true; }
    public function uninstall() { return true; }
}
