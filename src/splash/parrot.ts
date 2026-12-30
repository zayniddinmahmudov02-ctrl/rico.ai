/**
 * Kirish animatsiyasidagi to‘ti (logotipdagi to‘tining butun gavdasi), o‘ngga qaragan.
 * Koordinata boshi — panjalar turgan nuqta, bo‘yi taxminan 300 birlik.
 */
export interface Pose {
  /** null — qanot yig‘ilgan (qo‘nib turibdi), aks holda −1 (pastda) … 1 (tepada) */
  wing: number | null;
  /** tumshuq ochilishi: 0…1 */
  beak: number;
  /** bosh burilishi, radian */
  tilt: number;
  /** ko‘z: 1 ochiq, 0 yumuq */
  eye: number;
}

type G = CanvasRenderingContext2D;

const path = (d: string) => new Path2D(d);
const circle = (x: number, y: number, r: number) => {
  const p = new Path2D();
  p.arc(x, y, r, 0, Math.PI * 2);
  return p;
};

const SHAPES = {
  tailBack: path('M-30,-44C-58,-10 -86,40 -104,96C-78,84 -40,40 -8,-16Z'),
  tailFront: path('M-14,-34C-34,8 -52,60 -56,118C-30,96 -6,44 12,-20Z'),
  tailTip: path('M-50,72C-55,88 -57,102 -56,118C-46,109 -38,98 -30,84C-38,84 -44,80 -50,72Z'),
  body: path('M-50,-120C-68,-76 -56,-30 -20,-10C18,8 58,-16 66,-64C74,-110 56,-142 26,-156C-10,-168 -40,-150 -50,-120Z'),
  belly: path('M56,-122C78,-82 66,-26 20,-8C2,-34 8,-96 56,-122Z'),
  head: circle(14, -178, 60),
  crestRed: path('M34,-232C28,-268 6,-290 -28,-296C-12,-280 -6,-262 -8,-232Z'),
  crestOrange: path('M8,-234C-10,-262 -40,-272 -72,-262C-50,-254 -36,-238 -30,-214Z'),
  crestYellow: path('M-12,-222C-34,-240 -62,-240 -86,-222C-64,-218 -50,-204 -42,-184Z'),
  beakTop: path('M56,-212C92,-212 120,-184 116,-152C114,-136 104,-126 92,-124C96,-142 88,-154 72,-158L58,-160C50,-178 50,-196 56,-212Z'),
  beakTip: path('M116,-152C114,-136 104,-126 92,-124C96,-142 88,-154 72,-158C90,-156 106,-152 116,-152Z'),
  beakLow: path('M58,-162C72,-158 90,-154 92,-140C84,-128 64,-130 56,-146Z'),
  folded: path('M-36,-132C0,-142 32,-116 28,-80C24,-46 -8,-22 -54,-8C-58,-20 -62,-36 -62,-52C-66,-92 -58,-122 -36,-132Z'),
  feathers: path('M-44,-60C-24,-62 -2,-74 12,-92M-50,-38C-30,-40 -10,-52 4,-68'),
  spread: path('M6,-120C-30,-170 -96,-206 -172,-206C-156,-194 -154,-184 -162,-172C-138,-174 -132,-162 -138,-150C-112,-156 -106,-142 -112,-128C-82,-134 -44,-108 -14,-86C4,-92 12,-106 6,-120Z'),
  spreadTip: path('M-172,-206C-156,-194 -154,-184 -162,-172C-150,-173 -140,-180 -132,-188C-144,-198 -158,-204 -172,-206Z'),
  feetPerched: path('M-14,-14L-14,-2Q-26,-4 -28,11M-14,-2Q-11,2 -14,13M-14,-2Q0,-5 2,10M22,-14L22,-2Q10,-4 8,11M22,-2Q25,2 22,13M22,-2Q36,-5 38,10'),
  feetFlying: path('M-14,-16Q-22,-2 -36,0M14,-14Q6,0 -8,3'),
};

/** Oq hoshiya: yashil fonda qush aniq ajralib turishi uchun. */
function outline(g: G, shapes: Path2D[]) {
  g.strokeStyle = '#ffffff';
  g.lineWidth = 12;
  g.lineJoin = 'round';
  for (const shape of shapes) g.stroke(shape);
}

function fill(g: G, shape: Path2D, color: string) {
  g.fillStyle = color;
  g.fill(shape);
}

/** Qanot yelka atrofida tepaga-pastga qoqiladi. */
function flap(g: G, wing: number, draw: () => void) {
  g.save();
  g.translate(0, -104);
  g.scale(1, wing);
  g.translate(0, 104);
  draw();
  g.restore();
}

/** Dum yozuv ortida osilib turadi, shuning uchun alohida chiziladi. */
export function drawTail(g: G) {
  outline(g, [SHAPES.tailBack, SHAPES.tailFront]);
  fill(g, SHAPES.tailBack, '#087f5b');
  fill(g, SHAPES.tailFront, '#12b886');
  fill(g, SHAPES.tailTip, '#ffc531');
}

export function drawParrot(g: G, pose: Pose) {
  const { wing } = pose;

  if (wing !== null) {
    // narigi qanot
    g.save();
    g.translate(22, -10);
    flap(g, wing, () => {
      outline(g, [SHAPES.spread]);
      fill(g, SHAPES.spread, '#087f5b');
    });
    g.restore();
  }

  outline(g, [SHAPES.body]);
  fill(g, SHAPES.body, '#20c997');
  g.save();
  g.clip(SHAPES.body);
  fill(g, SHAPES.belly, '#e6fcf5');
  g.restore();

  g.lineCap = 'round';
  g.strokeStyle = '#ff8a3d';
  g.lineWidth = 9;
  g.stroke(wing === null ? SHAPES.feetPerched : SHAPES.feetFlying);

  if (wing === null) {
    fill(g, SHAPES.folded, '#0ca678');
    g.strokeStyle = '#087f5b';
    g.lineWidth = 5;
    g.stroke(SHAPES.feathers);
  }

  head(g, pose);

  if (wing !== null) {
    flap(g, wing, () => {
      outline(g, [SHAPES.spread]);
      fill(g, SHAPES.spread, '#12b886');
      fill(g, SHAPES.spreadTip, '#ffc531');
    });
  }
}

function head(g: G, { beak, tilt, eye }: Pose) {
  g.save();
  g.translate(10, -140);
  g.rotate(tilt);
  g.translate(-10, 140);

  outline(g, [SHAPES.crestRed, SHAPES.crestOrange, SHAPES.crestYellow, SHAPES.head, SHAPES.beakTop]);
  fill(g, SHAPES.crestRed, '#ff5a4e');
  fill(g, SHAPES.crestOrange, '#ff8a3d');
  fill(g, SHAPES.crestYellow, '#ffc531');
  fill(g, SHAPES.head, '#20c997');

  // pastki tumshuq ochiladi, ichida og‘iz bo‘shlig‘i ko‘rinadi
  if (beak > 0.05) {
    const mouth = new Path2D();
    mouth.moveTo(56, -160);
    mouth.lineTo(94, -156);
    mouth.lineTo(58 + 34 * Math.cos(beak * 0.55), -156 + 40 * Math.sin(beak * 0.55));
    mouth.closePath();
    fill(g, mouth, '#8f1d2c');
  }
  g.save();
  g.translate(58, -160);
  g.rotate(beak * 0.55);
  g.translate(-58, 160);
  fill(g, SHAPES.beakLow, '#12352a');
  g.restore();

  g.save();
  g.translate(56, -188);
  g.rotate(-beak * 0.14);
  g.translate(-56, 188);
  fill(g, SHAPES.beakTop, '#ffc531');
  fill(g, SHAPES.beakTip, '#ff8a3d');
  g.restore();

  g.save();
  g.translate(34, -190);
  g.scale(1, Math.max(eye, 0.1));
  fill(g, circle(0, 0, 23), '#ffffff');
  fill(g, circle(5, 0, 13), '#0b2a20');
  fill(g, circle(10, -6, 4.5), '#ffffff');
  g.restore();

  g.restore();
}
