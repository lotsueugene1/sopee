/** One app-wide status toast. Pages call notify(); the layout renders it. */
export function useToast() {
  const message = useState<string | null>('toast', () => null)
  const timer = useState<ReturnType<typeof setTimeout> | undefined>('toast:timer', () => undefined)
  function notify(text: string, ms = 3200) {
    message.value = text
    clearTimeout(timer.value)
    timer.value = setTimeout(() => (message.value = null), ms)
  }
  return { message, notify }
}
