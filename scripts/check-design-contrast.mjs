const pairs = [
  ['text on surface', '#17231E', '#FFFFFF', 4.5],
  ['secondary on surface', '#55645D', '#FFFFFF', 4.5],
  ['primary on soft surface', '#0F6B4F', '#E6F2EC', 4.5],
  ['gold on surface', '#8A6416', '#FFFFFF', 4.5],
  ['danger on soft danger', '#B5443A', '#FBECEA', 4.5],
  ['dark text on surface', '#062A1F', '#4DBF94', 4.5],
  ['dark secondary on dark surface', '#A3B5AC', '#121E19', 4.5],
];

function luminance(hex) {
  const rgb = hex.match(/[a-f\d]{2}/gi).map((value) => parseInt(value, 16) / 255);
  const linear = rgb.map((value) => value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function contrast(a, b) {
  const values = [luminance(a), luminance(b)].sort((left, right) => right - left);
  return (values[0] + 0.05) / (values[1] + 0.05);
}

let failed = false;
for (const [label, foreground, background, minimum] of pairs) {
  const ratio = contrast(foreground, background);
  const pass = ratio >= minimum;
  console.log(`${pass ? 'PASS' : 'FAIL'} ${label}: ${ratio.toFixed(2)}:1`);
  if (!pass) failed = true;
}

if (failed) process.exit(1);
