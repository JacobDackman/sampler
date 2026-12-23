import { THREAD_SETS, threadSet, type ThreadSet } from '../engine/threads.ts'
import { SHAPES } from './symbols.ts'

const pts = (p: [number, number][]) => p.map(([x, y]) => `${x * 20},${y * 20}`).join(' ')

/** A chart symbol on its own colour. */
export function Symbol({ thread, rgb, size = 20 }: { thread: number; rgb: [number, number, number]; size?: number }) {
  return (
    <svg className="symbol" width={size} height={size} viewBox="0 0 20 20" aria-hidden="true">
      <rect width="20" height="20" fill={`rgb(${rgb.join()})`} fillOpacity="0.3" />
      <g stroke="#10141c" strokeWidth="2" fill="#10141c">
        {SHAPES[thread - 1].map((m, i) =>
          'ring' in m ? (
            <circle key={i} cx="10" cy="10" r={m.ring * 20} fill="none" />
          ) : 'line' in m ? (
            <polyline key={i} points={pts(m.line)} />
          ) : (
            <polygon key={i} points={pts(m.fill)} strokeWidth="0" />
          ),
        )}
      </g>
    </svg>
  )
}

const Skein = ({ set }: { set: ThreadSet }) => (
  <span className="skein" aria-hidden="true">
    {set.threads.map((t, i) => (
      <i key={i} style={{ background: `rgb(${t.rgb.join()})` }} />
    ))}
  </span>
)

export function SetPicker({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  return (
    <fieldset className="sets">
      <legend>Threads</legend>
      {THREAD_SETS.map((s) => (
        <label key={s.id}>
          <input type="radio" name="set" checked={s.id === value} onChange={() => onPick(s.id)} />
          <Skein set={s} />
          {s.name}
        </label>
      ))}
    </fieldset>
  )
}

export function Shopping({ set, counts }: { set: string; counts: number[] }) {
  return (
    <table className="shopping">
      <thead>
        <tr>
          <th scope="col">Thread</th>
          <th scope="col">DMC</th>
          <th scope="col">Stitches</th>
        </tr>
      </thead>
      <tbody>
        {threadSet(set).threads.map((t, i) => (
          <tr key={i}>
            <th scope="row">
              <Symbol thread={i + 1} rgb={t.rgb} />
              {t.name}
            </th>
            <td>{t.code}</td>
            <td>{counts[i].toLocaleString()}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}
