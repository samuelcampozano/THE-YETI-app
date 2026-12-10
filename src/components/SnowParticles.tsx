import { Snowflake, Sparkle } from 'lucide-react'
import type { CSSProperties } from 'react'

const particles = Array.from({ length: 17 }, (_, index) => ({
  id: index,
  left: `${(index * 37 + 9) % 100}%`,
  delay: `${-((index * 13) % 23)}s`,
  duration: `${17 + (index * 7) % 16}s`,
  size: 9 + (index % 3) * 3,
}))

export default function SnowParticles() {
  return (
    <div className="snow-mist" aria-hidden="true">
      {particles.map((particle, index) => {
        const Icon = index % 4 === 0 ? Sparkle : Snowflake
        return <Icon key={particle.id} className="snowflake" style={{ left: particle.left, top: '-4%', width: particle.size, height: particle.size, '--delay': particle.delay, '--duration': particle.duration } as CSSProperties} />
      })}
    </div>
  )
}
