#!/bin/sh
# Name: Home Power Panel
set -eu
umask 077
dir=/mnt/us/home-power
state=/tmp/home-power-panel
[ -r "$dir/approved-origin" ] && [ ! -e "$dir/STOP" ] || exit 0
origin=$(cat "$dir/approved-origin")
case "$origin" in https://*) ;; *) exit 1 ;; esac
host=${origin#https://}
case "$host" in ''|*[!a-zA-Z0-9.-]*) exit 1 ;; esac
mkdir "$state" || exit 0
held=0
cleanup(){
 trap - EXIT HUP INT TERM
 if [ "$held" = 1 ]; then
   lipc-set-prop com.lab126.powerd preventScreenSaver 0 || true
 fi
 rmdir "$state" || true
}
trap cleanup EXIT HUP INT TERM
active(){ lipc-get-prop com.lab126.appmgrd activeApp; }
open_panel(){
 lipc-set-prop com.lab126.appmgrd start "app://com.lab126.browser#going?url=$origin/kindle/"
 sleep 10
 [ "$(active)" = com.lab126.browser ]
}
open_panel || exit 1
[ "$(lipc-get-prop com.lab126.powerd preventScreenSaver)" = 0 ] || exit 1
held=1
lipc-set-prop com.lab126.powerd preventScreenSaver 1
[ "$(lipc-get-prop com.lab126.powerd preventScreenSaver)" = 1 ] || exit 1
restarts=0
while [ -r "$dir/approved-origin" ] && [ ! -e "$dir/STOP" ]; do
 sleep 5
 foreground=$(active) || exit 1
 case "$foreground" in
  com.lab126.browser) ;;
  '') # A transient loss of foreground is not permission to interrupt a reader.
   sleep 5
   foreground=$(active) || exit 1
   [ -z "$foreground" ] || continue
   [ "$restarts" -lt 2 ] || exit 1
   restarts=$((restarts+1))
   open_panel || exit 1 ;;
  *) exit 0 ;;
 esac
 [ "$(lipc-get-prop com.lab126.powerd preventScreenSaver)" = 1 ] || exit 1
done
