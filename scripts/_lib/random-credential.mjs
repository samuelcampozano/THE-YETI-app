import { randomBytes } from 'node:crypto'

const characterGroups = [
  'ABCDEFGHJKLMNPQRSTUVWXYZ',
  'abcdefghijkmnopqrstuvwxyz',
  '23456789',
  '!#$%&()*+,-./:;<=>?@[]^_{|}~',
]
const alphabet = characterGroups.join('')

function sample(source) {
  return source[randomBytes(1)[0] % source.length]
}

export function generateEphemeralPassphrase(length = 32) {
  if (!Number.isInteger(length) || length < characterGroups.length) {
    throw new RangeError('Passphrase length is too short.')
  }
  const result = characterGroups.map(sample)
  while (result.length < length) result.push(sample(alphabet))
  for (let index = result.length - 1; index > 0; index--) {
    const swapIndex = randomBytes(1)[0] % (index + 1)
    ;[result[index], result[swapIndex]] = [result[swapIndex], result[index]]
  }
  return result.join('')
}
