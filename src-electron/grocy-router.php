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
$rawUri = (string)($_SERVER['REQUEST_URI'] ?? '/');
$rawPath = $rawUri;
$queryPos = strpos($rawPath, '?');
if ($queryPos !== false)
{
	$rawPath = substr($rawPath, 0, $queryPos);
}
$hashPos = strpos($rawPath, '#');
if ($hashPos !== false)
{
	$rawPath = substr($rawPath, 0, $hashPos);
}

$decodedPath = rawurldecode($rawPath);
$rawLower = strtolower($rawPath);
if (
	strpos($decodedPath, "\0") !== false
	|| strpos($decodedPath, '\\') !== false
	|| strpos($rawLower, '%5c') !== false
	|| strpos($decodedPath, '::') !== false
	|| preg_match('#(^|/)\.\.(/|$)#', $decodedPath) === 1
)
{
	http_response_code(400);
	header('Content-Type: text/plain; charset=utf-8');
	echo 'Bad Request';
	exit;
}

if ($rawPath !== '' && $rawPath[0] === '/' && $rawPath !== '/' && $publicDir !== false)
{
	$segments = explode('/', ltrim($decodedPath, '/'));
	$segmentsSafe = count($segments) > 0;
	foreach ($segments as $segment)
	{
		if (
			$segment === ''
			|| $segment === '.'
			|| $segment === '..'
			|| str_starts_with($segment, '.')
			|| str_contains($segment, ':')
			|| str_ends_with($segment, '.')
			|| str_ends_with($segment, ' ')
		)
		{
			$segmentsSafe = false;
			break;
		}
	}

	if ($segmentsSafe)
	{
		$expectedPath = $publicDir . DIRECTORY_SEPARATOR . implode(DIRECTORY_SEPARATOR, $segments);
		$candidate = realpath($expectedPath);
		$prefix = $publicDir . DIRECTORY_SEPARATOR;
		$withinPublic = $candidate !== false && (
			PHP_OS_FAMILY === 'Windows'
				? stripos($candidate, $prefix) === 0
				: str_starts_with($candidate, $prefix)
		);
		$canonicalMatches = $candidate !== false && (
			PHP_OS_FAMILY === 'Windows'
				? strcasecmp($candidate, $expectedPath) === 0
				: $candidate === $expectedPath
		);
		$blockedExtensions = [
			'php', 'phtml', 'phar', 'php5', 'php7', 'php8', 'inc',
			'htaccess', 'htpasswd', 'ini', 'db', 'sqlite', 'sqlite3',
			'sql', 'log', 'env', 'sh', 'bat', 'cmd', 'exe', 'dll',
		];
		$candidateExt = $candidate !== false ? strtolower(pathinfo($candidate, PATHINFO_EXTENSION)) : '';
		$candidateBase = $candidate !== false ? basename($candidate) : '';
		if (
			$candidate !== false
			&& $withinPublic
			&& $canonicalMatches
			&& is_file($candidate)
			&& !str_starts_with($candidateBase, '.')
			&& !in_array($candidateExt, $blockedExtensions, true)
		)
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
$datapathReal = realpath($datapath);
if ($publicDir !== false && $datapathReal !== false)
{
	$publicPrefix = $publicDir . DIRECTORY_SEPARATOR;
	$datapathInsidePublic = PHP_OS_FAMILY === 'Windows'
		? (strcasecmp($datapathReal, $publicDir) === 0 || stripos($datapathReal, $publicPrefix) === 0)
		: ($datapathReal === $publicDir || str_starts_with($datapathReal, $publicPrefix));
	if ($datapathInsidePublic)
	{
		http_response_code(500);
		echo 'Unable to run Grocy: GROCY_DATAPATH must not reside inside public/.';
		exit;
	}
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
