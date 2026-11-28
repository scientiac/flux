// Learn more https://docs.expo.dev/guides/customizing-metro
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Material Symbols are shipped as Android vector drawables (.xml) and rendered
// natively by @expo/ui's Jetpack Compose <Icon />.
config.resolver.assetExts.push('xml');

module.exports = config;
