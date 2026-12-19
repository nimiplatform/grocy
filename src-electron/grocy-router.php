<?php

declare(strict_types=1);

// Host-key gate: only the supervising Nimi Electron host (and its internal API calls)
// may talk to this loopback PHP server.
$expectedHostKey = getenv('GROCY_NIMI_HOST_KEY');
$actualHostKey = $_SERVER['HTTP_X_NIMI_HOST_KEY'] ?? '';
if (!is_string($expectedHostKey) || $expectedHostKey === '' || !is_string($actualHostKey) || !hash_equals($expectedHostKey, $actualHostKey))
{
	http_response_code(403);
	header('Content-Type: text/plain; charset=utf-8');
	echo 'Forbidden';
	exit;
}

// Restore the Electron renderer origin so Grocy's UrlManager emits matching links.
$forwardedHost = $_SERVER['HTTP_X_NIMI_FORWARDED_HOST'] ?? '';
if (is_string($forwardedHost) && preg_match('/^[a-z0-9.\-:\[\]]+$/i', $forwardedHost) === 1)
{
	$_SERVER['HTTP_HOST'] = $forwardedHost;
}
$forwardedProto = strtolower((string)($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? ''));
if ($forwardedProto === 'https')
{
	$_SERVER['HTTPS'] = 'on';
}

$grocyRoot = getenv('GROCY_APP_ROOT');
if (!is_string($grocyRoot) || $grocyRoot === '')
{
	$grocyRoot = dirname(__DIR__);
}
$grocyRootReal = realpath($grocyRoot);
if ($grocyRootReal === false)
{
	http_response_code(500);
	echo 'Unable to locate Grocy application root.';
	exit;
}

$publicDir = realpath($grocyRootReal . DIRECTORY_SEPARATOR . 'public');
$requestPath = parse_url((string)($_SERVER['REQUEST_URI'] ?? '/'), PHP_URL_PATH);
if (is_string($requestPath) && $requestPath !== '/' && $publicDir !== false)
{
	$decodedPath = rawurldecode($requestPath);
	if (strpos($decodedPath, "\0") === false && !str_ends_with(strtolower($decodedPath), '.php'))
	{
		$candidate = realpath($publicDir . DIRECTORY_SEPARATOR . ltrim($decodedPath, '/'));
		$prefix = $publicDir . DIRECTORY_SEPARATOR;
		$withinPublic = PHP_OS_FAMILY === 'Windows'
			? stripos((string)$candidate, $prefix) === 0
			: str_starts_with((string)$candidate, $prefix);
		if ($candidate !== false && is_file($candidate) && $withinPublic)
		{
			return false;
		}
	}
}

define('GROCY_IS_EMBEDDED_INSTALL', false);
$datapath = getenv('GROCY_DATAPATH');
if (!is_string($datapath) || trim($datapath) === '')
{
	http_response_code(500);
	echo 'Unable to run Grocy: GROCY_DATAPATH is not configured.';
	exit;
}
define('GROCY_DATAPATH', rtrim(str_replace('\\', '/', $datapath), '/'));

if (ob_get_level() === 0)
{
	ob_start();
}

require_once $grocyRootReal . '/helpers/PrerequisiteChecker.php';

try
{
	(new Grocy\Helpers\PrerequisiteChecker())->checkRequirements();
}
catch (Grocy\Helpers\ERequirementNotMet $ex)
{
	http_response_code(500);
	exit('Unable to run Grocy: ' . $ex->getMessage());
}

require_once $grocyRootReal . '/app.php';
