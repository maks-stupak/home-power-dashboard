#!/bin/sh
set -eu
sandbox=$(mktemp -d)
trap 'rm -f "$sandbox/approved-origin" "$sandbox/commands" "$sandbox/count" "$sandbox/panel" "$sandbox/sleep" "$sandbox/lipc-get-prop" "$sandbox/lipc-set-prop"; rmdir "$sandbox"' EXIT
export sandbox
export PATH="$sandbox:$PATH"
sed -e 's|dir=/mnt/us/home-power|dir=$sandbox|' -e 's|state=/tmp/home-power-panel|state=$sandbox/lock|' kindle/device/panel.sh > "$sandbox/panel"
echo https://fixture.invalid > "$sandbox/approved-origin"
printf '#!/bin/sh\nexit 0\n' > "$sandbox/sleep"
cat > "$sandbox/lipc-get-prop" <<'GET'
#!/bin/sh
case "$2" in
 activeApp)
  count=$(cat "$sandbox/count" 2>/dev/null || echo 0)
  echo $((count+1)) > "$sandbox/count"
  if [ "$count" -lt 2 ]; then echo com.lab126.browser; else echo com.lab126.booklet.home; fi ;;
 preventScreenSaver) if grep -q 'preventScreenSaver 1' "$sandbox/commands"; then echo 1; else echo 0; fi ;;
esac
GET
printf '#!/bin/sh\necho "$@" >> "$sandbox/commands"\n' > "$sandbox/lipc-set-prop"
chmod +x "$sandbox/sleep" "$sandbox/lipc-get-prop" "$sandbox/lipc-set-prop"
sh "$sandbox/panel"
grep -q 'https://fixture.invalid/kindle/' "$sandbox/commands"
test "$(tail -1 "$sandbox/commands")" = 'com.lab126.powerd preventScreenSaver 0'
test ! -d "$sandbox/lock"
echo "Home exit restores powerd"
