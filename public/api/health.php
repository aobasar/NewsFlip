<?php
// GET /api/health.php — which providers are configured (never the keys).
require_once __DIR__ . '/../../lib/bootstrap.php';
json_out(['ok' => true, 'version' => NF_VERSION, 'providers' => provider_status()]);
