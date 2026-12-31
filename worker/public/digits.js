// The strokes of each digit, in a box 1 tall. `turns` are the nodes where a stroke turns a corner into another limb.
// `from` and `takes` say when it is written, as parts of the time for the whole digit.
export const DIGITS = {
  4: [
    { from: 0, takes: .65, turns: [5], nodes: [[.53, .08], [.43, .21], [.33, .34], [.23, .47], [.13, .6], [.1, .675], [.17, .71], [.3, .71], [.42, .71], [.55, .71], [.7, .71]] },
    { from: .55, takes: .45, turns: [], nodes: [[.55, .08], [.555, .22], [.555, .36], [.555, .5], [.555, .64], [.555, .78], [.555, .92]] },
  ],
  5: [
    { from: 0, takes: 1, turns: [3, 6], nodes: [[.57, .09], [.44, .09], [.31, .09], [.17, .09], [.16, .2], [.15, .31], [.14, .415], [.194, .445], [.269, .403], [.352, .39], [.435, .408], [.507, .455], [.56, .525], [.587, .61], [.585, .7], [.555, .783], [.5, .851], [.426, .895], [.343, .91], [.26, .894], [.187, .849], [.133, .78]] },
  ],
};
