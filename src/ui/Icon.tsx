/** Icons drawn the way everything else here is: one square at a time. */
const ART = {
  play: ['.x.....', '.xx....', '.xxx...', '.xxxx..', '.xxx...', '.xx....', '.x.....'],
  stop: ['.......', '.xxxxx.', '.xxxxx.', '.xxxxx.', '.xxxxx.', '.xxxxx.', '.......'],
  mic: ['..xxx..', '..xxx..', '..xxx..', 'x.xxx.x', 'x..x..x', '.xxxxx.', '...x...'],
  photo: ['..xxx..', 'xxxxxxx', 'xx...xx', 'xx.x.xx', 'xx...xx', 'xxxxxxx', '.......'],
  print: ['.xxxxx.', '.x...x.', 'xxxxxxx', 'xxxxx.x', 'xxxxxxx', '.x...x.', '.xxxxx.'],
  needle: ['.....xx', '....x.x', '....xx.', '...x...', '..x....', '.x.....', 'x......'],
  gift: ['.xx.xx.', '..xxx..', 'xxxxxxx', 'x..x..x', 'xxxxxxx', 'x..x..x', 'xxxxxxx'],
  lock: ['..xxx..', '.x...x.', '.x...x.', 'xxxxxxx', 'xxx.xxx', 'xxx.xxx', 'xxxxxxx'],
  done: ['.......', '......x', '.....xx', 'x...xx.', 'xx.xx..', '.xxx...', '..x....'],
  back: ['...x...', '..xx...', '.xxxxxx', 'xxxxxxx', '.xxxxxx', '..xx...', '...x...'],
  next: ['...x...', '...xx..', 'xxxxxx.', 'xxxxxxx', 'xxxxxx.', '...xx..', '...x...'],
  bin: ['..xxx..', 'xxxxxxx', '.......', '.x.x.x.', '.x.x.x.', '.x.x.x.', '.xxxxx.'],
} as const
export type IconName = keyof typeof ART

export function Icon({ name, size = 21 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" width={size} height={size} viewBox="0 0 7 7" aria-hidden="true" shapeRendering="crispEdges">
      {ART[name].flatMap((row, y) =>
        [...row].map((c, x) => (c === 'x' ? <rect key={`${x}.${y}`} x={x} y={y} width="1" height="1" /> : null)),
      )}
    </svg>
  )
}
