<?php
use app\http\middleware\{CheckAdmin, ParamFilter};
use think\facade\Route;

Route::get(DIR_ADMIN.'/v1/six_reconcile/report', '\\addon\\six_reconcile\\controller\\AdminController@report')
    ->append(['_plugin'=>'six_reconcile', '_controller'=>'admin', '_action'=>'report'])
    ->middleware([ParamFilter::class, CheckAdmin::class]);
return 1;
