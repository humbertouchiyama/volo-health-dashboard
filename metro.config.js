// Learn more https://docs.expo.dev/versions/v58.0.0/config/metro/
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

const defaults = [config.resolver.blockList].flat();
const root = __dirname.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// Agent and build writes must not reload the app (spec 2026-12-05-refreshing-banner-loop).
const toolDirs = new RegExp(`^${root}[\\\\/]\\.(?:claude|cache)(?:[\\\\/]|$)`, defaults[0].flags);
config.resolver.blockList = [...defaults, toolDirs];

module.exports = config;
