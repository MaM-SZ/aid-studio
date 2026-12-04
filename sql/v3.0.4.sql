CREATE TABLE IF NOT EXISTS `aid_saved_media_work` (
  `id` bigint NOT NULL,
  `user_id` bigint NOT NULL,
  `task_id` bigint DEFAULT NULL,
  `result_index` int DEFAULT NULL,
  `media_type` varchar(8) NOT NULL,
  `title` varchar(120) NOT NULL,
  `storage_url` varchar(1024) NOT NULL,
  `file_size` bigint NOT NULL,
  `metadata_json` text NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `uk_saved_media_result` (`user_id`, `task_id`, `result_index`),
  KEY `idx_saved_media_list` (`user_id`, `media_type`, `id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
