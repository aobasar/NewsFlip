<?php
// Router for PHP's built-in server: block hidden files, 404 unknown paths, otherwise serve normally.
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
if (preg_match('#/\.#', $path) || str_starts_with($path, '/router.php')) {
    http_response_code(404);
    exit('Not found');
}
if ($path !== '/' && !is_file(__DIR__ . $path)) { // no silent fallback to index.php
    http_response_code(404);
    exit('Not found');
}
return false;
