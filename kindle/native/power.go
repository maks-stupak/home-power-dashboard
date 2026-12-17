package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"os/exec"
	"strings"
	"time"
)

const idleTarget = 15 * time.Minute
const sessionLimit = idleTarget + 3*time.Minute

func powerProp(key string, value ...string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	tool := "lipc-get-prop"
	if len(value) > 0 {
		tool = "lipc-set-prop"
	}
	out, err := exec.CommandContext(ctx, tool, append([]string{"com.lab126.powerd", key}, value...)...).Output()
	if err != nil {
		return "unavailable"
	}
	return strings.TrimSpace(string(out))
}

func acquireWake(prop func(string, ...string) string, mark func() bool) bool {
	if prop("preventScreenSaver") != "0" || !mark() {
		return false
	}
	return prop("preventScreenSaver", "1") == "" && prop("preventScreenSaver") == "1"
}
func beginTrial() bool {
	marker := os.Getenv("HP_MARKER")
	return acquireWake(powerProp, func() bool {
		return marker != "" && os.WriteFile(marker, []byte("held"), 0600) == nil
	})
}
func samplePower(stage string) {
	log.Printf("%s battery_pct=%s sleep_block=%s", stage, powerProp("battLevel"), powerProp("preventScreenSaver"))
}
func progress(elapsed time.Duration) string {
	if elapsed >= idleTarget {
		return "Ready - tap Tap test"
	}
	return fmt.Sprintf("Idle test: %d / 15 min", int(elapsed/time.Minute))
}
