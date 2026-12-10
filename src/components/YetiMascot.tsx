import { motion } from 'framer-motion'

export type YetiState = 'idle' | 'happy' | 'camera'

type Props = { state?: YetiState; className?: string; label?: string }

export default function YetiMascot({ state = 'idle', className = '', label = 'Yeti mascot' }: Props) {
  const happy = state === 'happy'
  return (
    <motion.div
      className={className}
      role="img"
      aria-label={label}
      animate={happy ? { y: [0, -9, 0], rotate: [0, -3, 3, 0] } : { y: [0, -5, 0] }}
      transition={{ duration: happy ? 0.65 : 3.3, repeat: happy ? 1 : Infinity, ease: 'easeInOut' }}
    >
      <svg viewBox="0 0 200 200" fill="none" aria-hidden="true">
        {happy && <g className="yeti-sparkles" stroke="#38BDF8" strokeWidth="3" strokeLinecap="round"><path d="M32 51v14m-7-7h14M164 48v14m-7-7h14M40 113v10m-5-5h10M161 109v10m-5-5h10" /></g>}
        <ellipse cx="101" cy="185" rx="55" ry="8" fill="#8ACFEA" opacity=".2" />
        <motion.g animate={{ rotate: state === 'camera' ? -3 : 0 }} style={{ transformOrigin: '100px 137px' }}>
          <path d="M53 124c0-28 18-49 47-49s47 21 47 49v32c0 16-13 28-29 28H82c-16 0-29-12-29-28v-32Z" fill="#E7F8FF" stroke="#B6E7FA" strokeWidth="3" />
          <path d="M55 125c7-12 17-17 28-16 7-12 19-18 33-15 7 2 12 6 16 12 10 0 17 6 19 16v-9c0-26-21-47-48-47s-48 21-48 47v12Z" fill="#fff" stroke="#B6E7FA" strokeWidth="3" strokeLinejoin="round" />
          <path d="M76 113c3-4 7-6 12-6m24 0c5 0 9 2 12 6" stroke="#B6E7FA" strokeWidth="5" strokeLinecap="round" />
          <motion.g animate={state === 'idle' ? { scaleY: [1, 1, .12, 1, 1] } : { scaleY: 1 }} transition={{ duration: 4.2, repeat: Infinity, times: [0, .43, .48, .53, 1] }} style={{ transformOrigin: '100px 128px' }}>
            <ellipse cx="86" cy="128" rx="4.3" ry="5.5" fill="#123D59" />
            <ellipse cx="115" cy="128" rx="4.3" ry="5.5" fill="#123D59" />
          </motion.g>
          <path d={happy ? 'M91 143c6 8 14 8 20 0' : 'M94 143c4 4 10 4 14 0'} stroke="#E68A9B" strokeWidth="3" strokeLinecap="round" />
          <ellipse cx="73" cy="139" rx="7" ry="4" fill="#F8AAB8" opacity=".55" />
          <ellipse cx="128" cy="139" rx="7" ry="4" fill="#F8AAB8" opacity=".55" />
          {state === 'camera' ? (
            <g transform="rotate(-8 100 157)"><rect x="82" y="145" width="37" height="29" rx="5" fill="#38BDF8" stroke="#0EA5E9" strokeWidth="2" /><path d="M89 145l3-5h13l3 5" fill="#7DD3FC" stroke="#0EA5E9" strokeWidth="2" strokeLinejoin="round"/><circle cx="101" cy="159" r="7" fill="#E0F7FF" stroke="#087EAE" strokeWidth="2"/><circle cx="101" cy="159" r="3" fill="#0EA5E9"/><circle cx="113" cy="150" r="1.5" fill="#fff"/></g>
          ) : <path d="M72 174c8 6 17 9 28 9s20-3 28-9" stroke="#C2EBF9" strokeWidth="3" strokeLinecap="round" />}
        </motion.g>
        <path d="M55 157c-8 2-13 8-14 15m103-15c8 2 13 8 14 15" stroke="#C9EDFA" strokeWidth="8" strokeLinecap="round" />
        <path d="M72 180c7 3 17 5 28 5s21-2 28-5" stroke="#A3DFF4" strokeWidth="3" strokeLinecap="round" />
      </svg>
    </motion.div>
  )
}
