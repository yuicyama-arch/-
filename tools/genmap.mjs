// マップ生成スクリプト(手作業で配置した矩形プリミティブから JSON を出力)
// 使い方: node tools/genmap.mjs > src/data/map01.json
//
// 凡例: '#' 壁  '.' 床  ',' 茂み  'c' 木箱  'C' 軍用箱  'E' 脱出ゾーン  'P' 開始位置
// 箱・脱出ゾーン・開始位置・敵はすべて候補地で、実際に使う場所はランごとに選ばれる(src/logic/RaidSetup.ts)
const W = 40;
const H = 40;
const g = Array.from({ length: H }, () => Array(W).fill('.'));

const rect = (x, y, w, h, ch) => {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) g[j][i] = ch;
};
// 中が空の建物(壁1枚)。doors: [x,y] の壁を床にして入口を作る
const building = (x, y, w, h, doors = []) => {
  rect(x, y, w, h, '#');
  rect(x + 1, y + 1, w - 2, h - 2, '.');
  for (const [dx, dy] of doors) g[dy][dx] = '.';
};
const bush = (x, y, w, h) => rect(x, y, w, h, ',');

// 外周
rect(0, 0, W, 1, '#');
rect(0, H - 1, W, 1, '#');
rect(0, 0, 1, H, '#');
rect(W - 1, 0, 1, H, '#');

// ---- 外周エリア(敵薄・報酬小) ----
bush(3, 2, 2, 2);
bush(32, 2, 3, 2);
bush(3, 25, 3, 2);
bush(3, 33, 2, 2);
bush(34, 16, 3, 2);
bush(31, 22, 4, 3);
g[23][30] = ','; g[23][34] = ',';
bush(19, 29, 3, 3);
g[30][18] = ','; g[30][22] = ',';

// 縦長の壁(遮蔽)
rect(14, 2, 2, 5, '#');
// 小屋
building(3, 7, 6, 5, [[6, 11]]);
g[10][5] = 'c';
building(13, 10, 5, 5, [[13, 12]]);
g[12][15] = 'c';
building(3, 17, 4, 5, [[4, 17]]);
building(33, 9, 4, 6, [[33, 12]]);
g[11][35] = 'c';
building(11, 28, 4, 4, [[12, 31]]);
building(11, 33, 6, 5, [[16, 35]]);
g[35][13] = 'c';
building(31, 33, 4, 5, [[31, 35]]);
building(31, 26, 5, 5, [[33, 30]]);
g[28][33] = 'c';
// L字の遮蔽
rect(26, 4, 4, 1, '#');
rect(26, 4, 1, 4, '#');
rect(29, 4, 1, 4, '#');

// ---- 中央エリア(敵濃・報酬大) ----
bush(18, 6, 5, 3);
g[6][19] = '.'; g[6][22] = '.'; g[8][18] = '.'; g[8][22] = '.';
building(20, 13, 11, 4, [[25, 13], [20, 15]]);
building(21, 16, 6, 5, [[26, 18], [23, 20]]);
g[18][23] = 'C';
building(14, 22, 11, 5, [[14, 24], [24, 24], [18, 26], [21, 26]]);
g[24][17] = 'C';
bush(15, 18, 4, 3);
g[18][15] = '.'; g[20][15] = '.'; g[18][18] = '.'; g[20][18] = '.';
bush(29, 10, 2, 2);

// 木箱(散在)
g[5][6] = 'c'; g[6][34] = 'c'; g[19][32] = 'c'; g[23][7] = 'c'; g[33][23] = 'c';

// 候補を足す時は、壁や他の候補に重ならないかを確かめる
const mark = (ch, spots) => {
  for (const [x, y] of spots) {
    if (g[y][x] !== '.') throw new Error(`'${ch}' at ${x},${y} is on '${g[y][x]}'`);
    g[y][x] = ch;
  }
};
mark('c', [[5, 19], [12, 29], [32, 35], [28, 6], [27, 14], [37, 8], [2, 14], [20, 35], [11, 20], [28, 30]]);
mark('C', [[22, 14], [22, 24], [28, 23], [21, 11]]);

// 脱出ゾーン(毎回どちらか1箇所)
mark('E', [[22, 2], [37, 35]]);

// 開始位置(四隅と辺の近く)
mark('P', [[2, 37], [2, 2], [37, 2], [2, 20], [37, 18], [20, 37]]);

// 敵の候補地。狙撃役は見通しのよい場所
const spots = (list) => list.map(([tx, ty]) => {
  if (g[ty][tx] === '#') throw new Error(`spot ${tx},${ty} is inside a wall`);
  return { tx, ty };
});
const enemySpots = {
  center: spots([[18, 24], [28, 19], [25, 10], [23, 21], [12, 19], [24, 15], [28, 25], [20, 11], [17, 16]]),
  outer: spots([[9, 25], [26, 33], [10, 15], [20, 33], [7, 32], [36, 28], [10, 4], [34, 20], [32, 7], [21, 5], [7, 14], [29, 37]]),
  sniper: spots([[12, 8], [26, 11], [37, 23], [24, 28], [9, 22], [8, 29], [30, 24], [23, 35], [30, 32], [31, 17], [19, 10]]),
};

// チュートリアルの場所。開始位置から右へ、箱 → 敵 → 脱出ゾーンの順に進む
const [spawn, crate, enemy, extract] = spots([[20, 37], [23, 37], [30, 31], [37, 35]]);
const tutorial = { spawn, crate, enemy, extract };

const rows = g.map((r) => r.join(''));
const out = {
  version: 1,
  name: 'map01',
  width: W,
  height: H,
  legend: {
    '#': 'wall',
    '.': 'floor',
    ',': 'bush',
    c: 'crate',
    C: 'milcrate',
    E: 'extract',
    P: 'spawn',
  },
  enemySpots,
  tutorial,
  rows,
};
process.stdout.write(JSON.stringify(out, null, 2) + '\n');
