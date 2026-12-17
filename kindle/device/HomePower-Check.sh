#!/bin/sh
umask 077
out=/mnt/us/documents/HomePower-Report.txt
tmp=/tmp/homepower-check-$$
set -C
{
 echo "Home Power / PW4 capability check"
 uname -m
 for tool in kpm jobman lipc-get-prop lipc-set-prop lipc-probe fbink curl mesquite chromium awesome awesome-client; do
   command -v "$tool" || echo "$tool: not in PATH"
 done
 for file in /usr/bin/*ota* /usr/sbin/*ota* /etc/upstart/*ota* /etc/init/*ota* /var/local/kmc /mnt/us/libkh/bin/fbink /mnt/us/koreader /mnt/us/documents/[Jj]obman*.sh /usr/local/bin/kpm /usr/local/bin/*[Kk][Pp][Mm]* /usr/bin/*[Kk][Pp][Mm]*; do
   [ -e "$file" ] && echo "$file"
 done
 if command -v lipc-get-prop >/dev/null; then
   for prop in preventScreenSaver battLevel status; do
     printf '%s: ' "$prop"
     lipc-get-prop com.lab126.powerd "$prop" || echo unavailable
   done
   printf 'Wireless enabled: '
   lipc-get-prop com.lab126.cmd wirelessEnable || echo unavailable
 fi
 if command -v lipc-probe >/dev/null; then
   for service in powerd appmgrd chromebar browser; do
     echo "$service capabilities"
     lipc-probe -a "com.lab126.$service" | grep -Ei 'preventScreenSaver|configureChrome|activeApp|foregroundApp|fullScreen|^.*[[:space:]]start[[:space:]]*$' | cut -c1-65
   done
 fi
 echo "Check complete"
} > "$tmp" 2>/dev/null || exit 1
if [ -e "$out" ]; then out="/mnt/us/documents/HomePower-Report-$$.txt"; fi
cat "$tmp" > "$out" && rm -f "$tmp"
