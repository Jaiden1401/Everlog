<?php
/**
 * Application configuration.
 */
return [
    'app_name'        => 'Everlog',
    'session_name'    => 'EVERLOG_SESSID',
    'session_lifetime'=> 60 * 60 * 24 * 14, // 14 days
    'log_file'        => dirname(__DIR__) . '/logs/app.log',
];
