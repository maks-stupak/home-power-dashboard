$ErrorActionPreference = "Stop"
$saved = @{}
foreach ($name in 'GOOS','GOARCH','GOARM','CGO_ENABLED') {
  $saved[$name] = [Environment]::GetEnvironmentVariable($name)
}
Push-Location $PSScriptRoot
try {
  $out = Join-Path $PSScriptRoot "dist"
  New-Item -ItemType Directory -Force -Path $out | Out-Null
  $env:GOOS="linux"
  $env:GOARCH="arm"
  $env:GOARM="7"
  $env:CGO_ENABLED="0"
  go mod verify
  if ($LASTEXITCODE) { throw 'Module verification failed' }
  go build -trimpath -buildvcs=false -ldflags '-s -w' -o "$out/HomePower-Native.arm" .
  if ($LASTEXITCODE) { throw 'Build failed' }
  $hash=(Get-FileHash "$out/HomePower-Native.arm").Hash.ToLowerInvariant()
  $source=(Get-Content launch.sh.in -Raw).Replace("__HASH__",$hash).Replace("`r","")
  [IO.File]::WriteAllText("$out/HomePower-Screen.sh",$source,[Text.UTF8Encoding]::new($false))
  $licenses=@("$(go env GOROOT)/LICENSE")
  foreach($module in @('github.com/jezek/xgb','golang.org/x/image','golang.org/x/text','golang.org/x/sys')){
    $licenses += "$(go list -m -f '{{.Dir}}' $module)/LICENSE"
  }
  $licenses += "$(go list -m -f '{{.Dir}}' golang.org/x/image)/font/gofont/ttfs/README"
  $licenses += "$PSScriptRoot/digits/LICENSE"
  $notices=($licenses | ForEach-Object { Get-Content $_ -Raw }) -join "`n"
  [IO.File]::WriteAllText("$out/HomePower-Native.licenses",$notices,[Text.UTF8Encoding]::new($false))
} finally {
  foreach ($name in $saved.Keys) {
    [Environment]::SetEnvironmentVariable($name, $saved[$name])
  }
  Pop-Location
}
