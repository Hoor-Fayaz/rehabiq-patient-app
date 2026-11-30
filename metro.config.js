const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

const config = {
  resolver: {
    assetExts: ['onnx', 'png', 'jpg', 'jpeg', 'ttf', 'mp3', 'wav'],
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
