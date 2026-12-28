// A simulated backlit seven-segment display, not a stored user photo.
export function drawScale({
  text,
  portrait = false,
  slope = -0.055,
  lean = 0.08,
}: {
  text: string;
  portrait?: boolean;
  slope?: number;
  lean?: number;
}) {
  const canvas = document.createElement('canvas');
  canvas.width = portrait ? 960 : 720;
  canvas.height = portrait ? 1280 : 480;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#484443';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.translate(portrait ? 480 : 360, portrait ? 880 : 240);
  c.transform(1, slope, lean, 1, 0, 0);
  c.fillStyle = '#b9b6b1';
  c.fillRect(-350, -600, 700, 780);
  const gradient = c.createLinearGradient(-150, 0, 120, 0);
  gradient.addColorStop(0, '#83bcff');
  gradient.addColorStop(1, '#a1e4ff');
  c.fillStyle = gradient;
  c.fillRect(-153, -68, 306, 136);
  c.fillStyle = '#0a268f';
  c.font = '15px sans-serif';
  c.fillText(text.includes('.') ? 'oz' : 'g', text.includes('.') ? -25 : 74, -43);
  const shapes: Record<string, string> = {
    '2': 'abdeg',
    '0': 'abcdef',
    '1': 'bc',
    '7': 'abc',
    '8': 'abcdefg',
    '5': 'acdfg',
    '6': 'acdefg',
  };
  const bars = [
    [
      [0, 0],
      [32, 0],
      [24, 8],
      [8, 8],
    ],
    [
      [34, 2],
      [34, 42],
      [30, 46],
      [25, 41],
      [25, 11],
    ],
    [
      [34, 94],
      [34, 54],
      [30, 50],
      [25, 55],
      [25, 85],
    ],
    [
      [0, 96],
      [32, 96],
      [24, 88],
      [8, 88],
    ],
    [
      [-2, 94],
      [-2, 54],
      [2, 50],
      [7, 55],
      [7, 85],
    ],
    [
      [-2, 2],
      [-2, 42],
      [2, 46],
      [7, 41],
      [7, 11],
    ],
    [
      [4, 48],
      [9, 44],
      [23, 44],
      [28, 48],
      [23, 52],
      [9, 52],
    ],
  ];
  let x = 101;
  for (const digit of text.split('').reverse()) {
    if (digit === '.') {
      c.beginPath();
      c.arc(x + 45, 60, 3.2, 0, Math.PI * 2);
      c.fill();
      continue;
    }
    bars.forEach((bar, i) => {
      if (!shapes[digit].includes('abcdefg'[i])) return;
      c.beginPath();
      for (const [a, b] of bar) c.lineTo(x + a, b - 34);
      c.fill();
    });
    x -= 55;
  }
  return canvas;
}
