'use strict';

const { TestEnvironment } = require('jest-expo/src/preset/nativeEnvironment');

// A test's process.env is a copy, so setTimeZone sets the worker's real TZ (spec u5 AC 5, AC 10).
class TimeZoneEnvironment extends TestEnvironment {
  async setup() {
    await super.setup();
    this.savedZone = process.env.TZ;
    this.global.setTimeZone = (zone) => setZone(zone ?? this.savedZone); // undefined restores
  }

  async teardown() {
    setZone(this.savedZone);
    await super.teardown();
  }
}

function setZone(zone) {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
}

module.exports = TimeZoneEnvironment;
module.exports.TestEnvironment = TimeZoneEnvironment;
