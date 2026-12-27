<?php
return [[
    'title'=>'auth_six_reconcile_group', 'url'=>'', 'parent'=>'', 'description'=>'零零陆上下游对账',
    'child'=>[[
        'title'=>'auth_six_reconcile_report', 'url'=>'index', 'description'=>'查看及导出全站上下游对账',
        'auth_rule'=>['addon\\six_reconcile\\controller\\AdminController::report']
    ]]
]];
