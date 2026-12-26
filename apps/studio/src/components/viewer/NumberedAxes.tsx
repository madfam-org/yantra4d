import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Text, Line } from '@react-three/drei'
import { MathUtils, Vector3, type Group } from 'three'
import { STUDIO_LABEL_FONT } from '@/lib/studioFonts'

const AXIS_LENGTH = 100
const TICK_INTERVAL = 10
const TICK_SIZE = 1.5
/** How far beside its axis a number stands, clear of the tick. */
const NUMBER_GAP = 2
/** Seen this close to end-on, an axis measures nothing and its numbers pile up in front of the part. */
const END_ON = Math.cos(MathUtils.degToRad(20))
const look = new Vector3()
// The axes lie in the plane of the floor. Drawn a hair nearer the camera, they are not cut up by its
// lines. A line always faces the camera, so along its edges the floor is nearer and it needs more.
const TEXT_ABOVE_FLOOR = -1
const LINE_ABOVE_FLOOR = { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 }

interface AxisLineProps {
  direction: number
  color: string
  label: string
}

const AxisLine = ({ direction, color, label }: AxisLineProps) => {
  const textRef = useRef<Group>(null)
  useFrame(({ camera }) => {
    if (textRef.current) textRef.current.visible = Math.abs(camera.getWorldDirection(look).getComponent(direction)) < END_ON
  })

  const end: [number, number, number] = [0, 0, 0]
  end[direction] = AXIS_LENGTH

  // The model fills the positive side of every axis from zero on, so the numbers stand on the other.
  const alongX = direction === 0
  const ticks: { numberPos: [number, number, number]; tickStart: [number, number, number]; tickEnd: [number, number, number]; value: number }[] = []
  for (let i = TICK_INTERVAL; i <= AXIS_LENGTH; i += TICK_INTERVAL) {
    const pos: [number, number, number] = [0, 0, 0]
    pos[direction] = i
    const perp = (direction + 1) % 3
    const tickStart: [number, number, number] = [...pos]
    const tickEnd: [number, number, number] = [...pos]
    tickStart[perp] = -TICK_SIZE
    tickEnd[perp] = TICK_SIZE
    const numberPos: [number, number, number] = [...pos]
    numberPos[alongX ? 1 : 0] = -NUMBER_GAP
    ticks.push({ numberPos, tickStart, tickEnd, value: i })
  }

  const labelPos: [number, number, number] = [0, 0, 0]
  labelPos[direction] = AXIS_LENGTH + 6

  return (
    <group>
      <Line points={[[0, 0, 0] as [number, number, number], end]} color={color} lineWidth={2} {...LINE_ABOVE_FLOOR} />
      {ticks.map(({ tickStart, tickEnd, value }) => (
        <Line key={value} points={[tickStart, tickEnd] as [number, number, number][]} color={color} lineWidth={1} {...LINE_ABOVE_FLOOR} />
      ))}
      <group ref={textRef}>
        {ticks.map(({ numberPos, value }) => (
          <Text
            key={value}
            position={numberPos}
            font={STUDIO_LABEL_FONT}
            fontSize={3}
            color={color}
            anchorX={alongX ? 'center' : 'right'}
            anchorY={alongX ? 'top' : 'middle'}
            depthOffset={TEXT_ABOVE_FLOOR}
          >
            {String(value)}
          </Text>
        ))}
        <Text position={labelPos} font={STUDIO_LABEL_FONT} fontSize={5} color={color} anchorX="center" anchorY="middle" depthOffset={TEXT_ABOVE_FLOOR}>
          {label}
        </Text>
      </group>
    </group>
  )
}

const DEFAULT_AXIS_COLORS = ['#ef4444', '#22c55e', '#3b82f6']

interface NumberedAxesProps {
  axisColors?: string[]
}

const NumberedAxes = ({ axisColors = DEFAULT_AXIS_COLORS }: NumberedAxesProps) => (
  <group>
    <AxisLine direction={0} color={axisColors[0]} label="X" />
    <AxisLine direction={1} color={axisColors[1]} label="Y" />
    <AxisLine direction={2} color={axisColors[2]} label="Z" />
  </group>
)

export default NumberedAxes
