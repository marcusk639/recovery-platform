// react-native-dotenv inlines process.env.X from homegroups/mobile/.env (falling
// back to the shell), which is how the Stripe publishable key reaches App.tsx.
// Pinned by scripts/babel-config.test.js.
module.exports = {
  presets: ['module:@react-native/babel-preset'],
  plugins: [['module:react-native-dotenv']],
};
