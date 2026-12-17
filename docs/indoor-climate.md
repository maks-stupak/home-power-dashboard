# Indoor Climate

Bedroom Korney and Living Room use Xiaomi Mijia LYWSD03MMC with PVVX
ATC_MiThermometer. The ESP32 listens to BTHome v2 on its existing passive BLE
scanner. The optional climate package uses a separate HTTPS request every
minute while fresh packets are available. BMS connection, pause and telemetry
stay on their existing routes and schedules.

## Sensor and gateway setup

1. In the PVVX flasher, connect to each sensor, select **BTHome** advertising,
   use legacy 1M advertising, disable advertising encryption and save the
   configuration. Disconnect and verify service data UUID `FCD2` on a BLE
   scanner. Note each sensor's advertising MAC and match it to its room.
2. Set the Worker variable `CLIMATE_SENSORS` to JSON such as
   `{"korney":"aabbccddeeff","living":"112233445566"}` using the actual MACs
   without separators. Set the Worker secret `CLIMATE_INGEST_TOKEN` to a dedicated random token. Keep the mapping and token out of Git.
3. Preserve the existing `firmware/secrets.yaml` BMS settings. Add
   `climate_macs` with the same lowercase MACs separated and surrounded by
   commas, for example `",aabbccddeeff,112233445566,"`, and
   `climate_telemetry_url` ending in `/telemetry/climate` on the dashboard Worker. Set
   `climate_authorization` to the climate token prefixed with `Bearer `. See
   [the secrets example](../firmware/secrets.example.yaml).
4. Build with `esphome compile firmware/battery-bridge-with-climate.yaml`.
   When USB is available, upload with
   `esphome run firmware/battery-bridge-with-climate.yaml --device COM5`,
   using the actual USB serial port reported by Windows.
5. Check that both rooms report temperature, humidity, battery and a recent
   reading in the PWA and Kindle. Check the BMS readings before and after the
   flash, then verify pause and reconnect. The prior
   `firmware/battery-bridge.yaml` is available for rollback.

## Data contract

`POST /telemetry/climate` accepts a JSON object mapping normalized advertising
MACs to hex-encoded BTHome service data, starting with the device information
byte. It uses the dedicated climate ingest bearer token. The backend accepts
unencrypted v2 packets for configured sensors and stores the latest reading.
A timestamp is the server receipt time in Unix milliseconds. The gateway
only forwards recently received packets. A reading becomes stale after
five minutes without a valid update.

`GET /app/api/climate` returns an array with `id`, `label`, `status`, and,
when available, `temperature` in Celsius, `humidity` and `battery` in percent,
and `measuredAt`. PWA also receives the array as `indoorClimate` on the
dashboard response. Kindle uses its existing `GET /app/api/kindle/rooms`
route. Extra sensor IDs can be added to the Worker and gateway allowlists
without changing ingestion or PWA rendering. The Kindle layout has two
dedicated BLE room slots.

[PVVX firmware](https://github.com/pvvx/ATC_MiThermometer) ·
[BTHome v2 format](https://bthome.io/format/)
