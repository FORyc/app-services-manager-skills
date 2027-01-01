param(
  [Parameter(Mandatory = $true)][string]$ProjectRoot,
  [Parameter(Mandatory = $true)][string]$ModulePath,
  [Parameter(Mandatory = $true)][string]$ServiceId,
  [Parameter(Mandatory = $true)][string]$StateDir,
  [string]$MavenBin = "mvn.cmd",
  [string]$MavenSettings = "",
  [string]$MavenLocalRepo = "",
  [switch]$Force
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem

$resolvedRoot = (Resolve-Path $ProjectRoot).Path
$moduleDir = if ($ModulePath -eq "." -or [string]::IsNullOrWhiteSpace($ModulePath)) {
  $resolvedRoot
} else {
  (Resolve-Path (Join-Path $resolvedRoot $ModulePath)).Path
}
$classesDir = Join-Path $moduleDir "target\classes"
$modulePom = Join-Path $moduleDir "pom.xml"
$rootPom = Join-Path $resolvedRoot "pom.xml"

if (-not (Test-Path $modulePom)) {
  throw "pom.xml not found: $modulePom"
}
if (-not (Test-Path $StateDir)) {
  New-Item -ItemType Directory -Path $StateDir -Force | Out-Null
}

function Get-Sha256Hex([byte[]]$bytes) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  try {
    return ([System.BitConverter]::ToString($sha.ComputeHash($bytes))).Replace("-", "").ToLowerInvariant()
  } finally {
    $sha.Dispose()
  }
}

$fpParts = New-Object System.Collections.Generic.List[string]
$fpParts.Add("dfs-v2")
$fpParts.Add("modulePom:" + (Get-Sha256Hex ([System.IO.File]::ReadAllBytes($modulePom))))
if (($rootPom -ne $modulePom) -and (Test-Path $rootPom)) {
  $fpParts.Add("rootPom:" + (Get-Sha256Hex ([System.IO.File]::ReadAllBytes($rootPom))))
}
if (-not [string]::IsNullOrWhiteSpace($MavenSettings) -and (Test-Path $MavenSettings)) {
  $fpParts.Add("settings:" + (Get-Sha256Hex ([System.IO.File]::ReadAllBytes($MavenSettings))))
}
if (-not [string]::IsNullOrWhiteSpace($MavenLocalRepo)) {
  $fpParts.Add("localRepo:" + $MavenLocalRepo)
}
$fingerprint = Get-Sha256Hex ([System.Text.Encoding]::UTF8.GetBytes(($fpParts -join "`n")))

$metaFile = Join-Path $StateDir "$ServiceId.cp.meta.json"
$manifestJar = Join-Path $StateDir "$ServiceId-classpath.jar"

if ((-not $Force) -and (Test-Path $metaFile) -and (Test-Path $manifestJar)) {
  try {
    $meta = Get-Content $metaFile -Raw | ConvertFrom-Json
    if ($meta.fingerprint -eq $fingerprint) {
      @{
        cached = $true
        manifestJar = $manifestJar
        entriesCount = [int]$meta.entriesCount
        droppedCount = [int]$meta.droppedCount
      } | ConvertTo-Json -Compress
      exit 0
    }
  } catch {
    # Cache unreadable, rebuild
  }
}

$tmpTree = Join-Path $StateDir "$ServiceId.tmp.tree"
$tmpRawCp = Join-Path $StateDir "$ServiceId.tmp.raw.cp"

$mvnArgs = New-Object System.Collections.Generic.List[string]
if (-not [string]::IsNullOrWhiteSpace($MavenSettings)) {
  $mvnArgs.Add("-s"); $mvnArgs.Add($MavenSettings)
}
if (-not [string]::IsNullOrWhiteSpace($MavenLocalRepo)) {
  $mvnArgs.Add("-Dmaven.repo.local=$MavenLocalRepo")
}
if ($ModulePath -ne "." -and -not [string]::IsNullOrWhiteSpace($ModulePath)) {
  $mvnArgs.Add("-pl"); $mvnArgs.Add($ModulePath)
}
$mvnArgs.Add("dependency:tree")
$mvnArgs.Add("-Dscope=runtime")
$mvnArgs.Add("-DoutputFile=$tmpTree")
$mvnArgs.Add("dependency:build-classpath")
$mvnArgs.Add("-Dmdep.outputFile=$tmpRawCp")
$mvnArgs.Add("-DincludeScope=runtime")
$mvnArgs.Add("-q")

Push-Location $resolvedRoot
try {
  & $MavenBin @mvnArgs
  if ($LASTEXITCODE -ne 0) {
    throw "Maven dependency resolution failed with exit code $LASTEXITCODE"
  }
} finally {
  Pop-Location
}

if (-not (Test-Path $tmpRawCp)) {
  throw "Maven did not produce classpath file: $tmpRawCp"
}

$rawCpText = (Get-Content $tmpRawCp -Raw).Trim()
$remaining = New-Object System.Collections.Generic.List[string]
if (-not [string]::IsNullOrWhiteSpace($rawCpText)) {
  $rawCpText.Split([System.IO.Path]::PathSeparator) | ForEach-Object { $_.Trim() } | Where-Object { $_ } | Sort-Object -Unique | ForEach-Object {
    $remaining.Add($_)
  }
}

$ordered = New-Object System.Collections.Generic.List[string]
$ordered.Add($classesDir)

if (Test-Path $tmpTree) {
  $rootNorm = $resolvedRoot.Replace("\", "/").TrimEnd("/").ToLowerInvariant() + "/"
  foreach ($line in (Get-Content $tmpTree)) {
    if ($line -match '(?:\+-|\\-)\s+([^ ()]+)') {
      $parts = $Matches[1].Split(":")
      if ($parts.Length -lt 5) { continue }
      $scope = $parts[$parts.Length - 1]
      if ($scope -ne "compile" -and $scope -ne "runtime") { continue }
      $version = $parts[$parts.Length - 2]
      $group = $parts[0]
      $artifact = $parts[1]
      $classifier = if ($parts.Length -ge 6) { $parts[3] } else { "" }
      $filename = if ($classifier) { "$artifact-$version-$classifier.jar" } else { "$artifact-$version.jar" }
      $suffix = "/" + $group.Replace(".", "/") + "/" + $artifact + "/" + $version + "/" + $filename
      $suffixLower = $suffix.ToLowerInvariant()

      $foundIdx = -1
      for ($i = 0; $i -lt $remaining.Count; $i++) {
        if ($remaining[$i].Replace("\", "/").ToLowerInvariant().EndsWith($suffixLower)) {
          $foundIdx = $i; break
        }
      }
      if ($foundIdx -lt 0) {
        for ($i = 0; $i -lt $remaining.Count; $i++) {
          $v = $remaining[$i]
          $vNorm = $v.Replace("\", "/").ToLowerInvariant()
          if (([System.IO.Path]::GetFileName($v) -ieq $filename) -and ([System.IO.Path]::GetFileName([System.IO.Path]::GetDirectoryName($v)) -ieq "target") -and $vNorm.StartsWith($rootNorm)) {
            $foundIdx = $i; break
          }
        }
      }
      if ($foundIdx -ge 0) {
        $ordered.Add($remaining[$foundIdx])
        $remaining.RemoveAt($foundIdx)
      }
    }
  }
}
foreach ($r in $remaining) { $ordered.Add($r) }

function Get-JarArtifactId([string]$entry) {
  $base = [System.IO.Path]::GetFileName($entry) -replace '\.jar$', ''
  return ($base -replace '-\d[\w.-]*$', '').ToLowerInvariant()
}

$testIds = [System.Collections.Generic.HashSet[string]]::new([string[]]@(
  "junit","junit-jupiter","junit-jupiter-api","junit-jupiter-engine","junit-jupiter-params",
  "junit-vintage-engine","junit-platform-commons","junit-platform-engine","junit-platform-launcher",
  "junit-platform-suite-api","hamcrest","hamcrest-core","hamcrest-library","mockito-core",
  "mockito-inline","mockito-junit-jupiter","assertj-core","testng","spring-boot-starter-test",
  "spring-test","jsonassert","xmlunit-core","pandora-boot-test"
))
$slf4jBindings = [System.Collections.Generic.HashSet[string]]::new([string[]]@(
  "logback-classic","slf4j-log4j12","slf4j-reload4j","slf4j-jdk14","slf4j-simple",
  "slf4j-nop","slf4j-jcl","log4j-slf4j-impl","log4j-slf4j2-impl"
))
$log4j12Bindings = [System.Collections.Generic.HashSet[string]]::new([string[]]@("slf4j-log4j12","slf4j-reload4j"))

$dropped = New-Object System.Collections.Generic.List[object]
$kept = New-Object System.Collections.Generic.List[string]
foreach ($e in $ordered) {
  $base = [System.IO.Path]::GetFileName($e)
  if ($e -match '\.jar$' -and (($base -match '[-.]tests?\.jar$') -or ($base -match '[-.]test-sources\.jar$') -or $testIds.Contains((Get-JarArtifactId $e)))) {
    $dropped.Add(@{ jar = $base; reason = "test-scoped" })
    continue
  }
  $kept.Add($e)
}

$hasLogback = $false
$hasLog4jOverSlf4j = $false
foreach ($e in $kept) {
  $aid = Get-JarArtifactId $e
  if ($aid -eq "logback-classic") { $hasLogback = $true }
  if ($aid -eq "log4j-over-slf4j") { $hasLog4jOverSlf4j = $true }
}

$finalEntries = New-Object System.Collections.Generic.List[string]
foreach ($e in $kept) {
  $aid = Get-JarArtifactId $e
  if ($hasLogback -and $slf4jBindings.Contains($aid) -and $aid -ne "logback-classic") {
    $dropped.Add(@{ jar = [System.IO.Path]::GetFileName($e); reason = "slf4j-binding-conflict" })
    continue
  }
  if ($hasLog4jOverSlf4j -and ($log4j12Bindings.Contains($aid) -or $aid -eq "log4j")) {
    $dropped.Add(@{ jar = [System.IO.Path]::GetFileName($e); reason = "log4j-over-slf4j-loop" })
    continue
  }
  $finalEntries.Add($e)
}

function Wrap-Manifest72([string]$line) {
  $utf8 = [System.Text.Encoding]::UTF8
  $bytes = $utf8.GetBytes($line)
  if ($bytes.Length -le 72) { return $line + "`r`n" }
  $sb = New-Object System.Text.StringBuilder
  $offset = 0
  $first = $true
  while ($offset -lt $bytes.Length) {
    $budget = if ($first) { 72 } else { 71 }
    $take = [Math]::Min($budget, $bytes.Length - $offset)
    while ($take -gt 1 -and ($offset + $take) -lt $bytes.Length -and (($bytes[$offset + $take] -band 0xC0) -eq 0x80)) {
      $take--
    }
    if (-not $first) { [void]$sb.Append(" ") }
    [void]$sb.Append($utf8.GetString($bytes, $offset, $take))
    [void]$sb.Append("`r`n")
    $offset += $take
    $first = $false
  }
  return $sb.ToString()
}

$urls = New-Object System.Collections.Generic.List[string]
foreach ($e in $finalEntries) {
  $abs = [System.IO.Path]::GetFullPath($e)
  $u = ([System.Uri]::new($abs)).AbsoluteUri
  if (($abs -notmatch '\.jar$') -and (-not $u.EndsWith("/"))) { $u += "/" }
  $urls.Add($u)
}

$mfText = (Wrap-Manifest72 "Manifest-Version: 1.0") +
          (Wrap-Manifest72 ("Class-Path: " + ($urls -join " "))) +
          (Wrap-Manifest72 "Created-By: asm-skills") + "`r`n"
$mfBytes = [System.Text.Encoding]::UTF8.GetBytes($mfText)

$tmpJar = "$manifestJar.tmp"
if (Test-Path $tmpJar) { Remove-Item $tmpJar -Force }
$fs = [System.IO.File]::Open($tmpJar, [System.IO.FileMode]::Create)
try {
  $zip = New-Object System.IO.Compression.ZipArchive($fs, [System.IO.Compression.ZipArchiveMode]::Create, $false)
  try {
    $entry = $zip.CreateEntry("META-INF/MANIFEST.MF", [System.IO.Compression.CompressionLevel]::NoCompression)
    $es = $entry.Open()
    try {
      $es.Write($mfBytes, 0, $mfBytes.Length)
    } finally {
      $es.Dispose()
    }
  } finally {
    $zip.Dispose()
  }
} finally {
  $fs.Dispose()
}
Move-Item -Path $tmpJar -Destination $manifestJar -Force

$metaObj = @{
  fingerprint = $fingerprint
  entriesCount = $finalEntries.Count
  droppedCount = $dropped.Count
  updatedAt = (Get-Date).ToString("o")
}
$metaObj | ConvertTo-Json | Set-Content -Path $metaFile -Encoding UTF8

Remove-Item $tmpTree, $tmpRawCp -ErrorAction SilentlyContinue

@{
  cached = $false
  manifestJar = $manifestJar
  entriesCount = $finalEntries.Count
  droppedCount = $dropped.Count
  dropped = $dropped
} | ConvertTo-Json -Compress
