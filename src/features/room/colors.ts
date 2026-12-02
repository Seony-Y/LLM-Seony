/** 비서 몸 색. 머리의 새싹은 그대로 둔다. id는 설정에 저장된다. */
export const ASSISTANT_COLORS = [
  { id: 'sprout', name: '새싹', skin: '#bfdc8c', sheen: '#f4ffd0', belly: '#eaf5c9', feet: '#a6c877' },
  { id: 'sky', name: '하늘', skin: '#a9cfe8', sheen: '#eef8ff', belly: '#e3f1fa', feet: '#86b2d0' },
  { id: 'peach', name: '복숭아', skin: '#f4bfa6', sheen: '#fff0e6', belly: '#fbe3d6', feet: '#e09f86' },
  { id: 'lavender', name: '라벤더', skin: '#c9b8e8', sheen: '#f5efff', belly: '#ece5f8', feet: '#a895cf' },
  { id: 'lemon', name: '레몬', skin: '#f2dc82', sheen: '#fffbe0', belly: '#faf1c8', feet: '#d8bd5c' },
  { id: 'mint', name: '민트', skin: '#9fdcc7', sheen: '#eafff7', belly: '#dcf3ea', feet: '#7cbfa8' },
] as const

export type AssistantColor = (typeof ASSISTANT_COLORS)[number]

/** 모르는 id면 처음 색. */
export function assistantColor(id: string | undefined): AssistantColor {
  return ASSISTANT_COLORS.find((color) => color.id === id) ?? ASSISTANT_COLORS[0]
}
