INSERT INTO sys_dict_data
    (dict_sort, dict_label, dict_value, dict_type, css_class, list_class, is_default, status, create_by, create_time, remark)
SELECT 3, 'Waffo', 'waffo', 'aid_pay_channel', '', 'primary', 'N', '0', 'system', NOW(), 'Waffo Pancake'
WHERE NOT EXISTS (SELECT 1 FROM sys_dict_data WHERE dict_type = 'aid_pay_channel' AND dict_value = 'waffo');
