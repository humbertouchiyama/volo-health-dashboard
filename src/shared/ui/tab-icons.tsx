import type { ReactNode } from 'react';
import Svg, { Circle, Path } from 'react-native-svg';

// Shapes from the design nav in Today.dc.html.
function icon(color: string, children: ReactNode) {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.5}>
      {children}
    </Svg>
  );
}

export const TabIcons: Record<string, (color: string) => ReactNode> = {
  index: (color) =>
    icon(
      color,
      <>
        <Circle cx={12} cy={12} r={9} />
        <Circle cx={12} cy={12} r={5} />
        <Circle cx={12} cy={12} r={1.5} fill={color} />
      </>,
    ),
  scores: (color) =>
    icon(
      color,
      <>
        <Path d="M12 3 20 8v8l-8 5-8-5V8Z" strokeLinejoin="round" />
        <Path d="M12 8l4 2.5v3L12 16l-4-2.5v-3Z" strokeLinejoin="round" />
      </>,
    ),
  activity: (color) => icon(color, <Path d="M3 12h4l2-6 4 12 2-6h6" strokeLinecap="round" strokeLinejoin="round" />),
  labs: (color) =>
    icon(
      color,
      <>
        <Path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3" strokeLinecap="round" />
        <Path d="M7.5 15h9" strokeLinecap="round" />
      </>,
    ),
};
