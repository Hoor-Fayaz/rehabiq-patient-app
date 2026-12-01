const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

const defaultConfig = getDefaultConfig(__dirname);
const defaultAssetExts = defaultConfig.resolver?.assetExts ?? [];
const extraAssetExts = ['onnx', 'png', 'jpg', 'jpeg', 'ttf', 'mp3', 'wav'];

const config = {
  resolver: {
    assetExts: Array.from(new Set([...defaultAssetExts, ...extraAssetExts])),
  },
};

module.exports = mergeConfig(defaultConfig, config);
