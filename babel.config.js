// Path aliases (@components, @redux, ...) are defined once in tsconfig.json.
// Metro/Expo resolves them natively; Jest maps them in package.json.
module.exports = {
  presets: ['babel-preset-expo'],
};
