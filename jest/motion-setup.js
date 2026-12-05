require('react-native-reanimated').setUpTests();

// Gesture Handler 3 calls worklets' web-only getUIRuntimeHolder in a microtask (u1 spec Problem).
jest.mock('react-native-gesture-handler/lib/module/handlers/gestures/installUIRuntimeBindings', () => ({
  installUIRuntimeBindings: () => {},
}));

// Tests see final motion state unless they opt in (u1 spec Design 4).
let mockMotionReduced = true;
global.setMotionReduced = (reduced) => {
  mockMotionReduced = reduced;
};
jest.mock('../src/shared/motion/reduced-motion', () => ({
  useMotionReduced: () => mockMotionReduced,
}));
afterEach(() => {
  mockMotionReduced = true;
});
