import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import confetti from 'canvas-confetti'
import { useLocation, useNavigate } from 'react-router-dom'
import { ACTIONS_100, ANIMALS_100, FOODS_200 } from '@/data/common-word-banks'
import { TOP_100_MOVIES } from '@/data/top-movies'

type Category = 'animals' | 'movies' | 'actions' | 'food' | 'sports'
type Language = 'en' | 'es'

type WordEntry = {
  category: Category
  en: string
  es: string
}

type RoundResult = {
  round: number
  team: number
  points: number
}

type PhotoCard = {
  key: string
  imageUrl: string
}

type CommonsResponse = {
  query?: {
    pages?: Record<
      string,
      {
        imageinfo?: Array<{
          thumburl?: string
          url?: string
        }>
      }
    >
  }
}

const TEAM_NAMES = ['Team A', 'Team B']
const PREFETCH_BEFORE_ROUND = 6
const PREFETCH_LOW_WATER = 3
const PREFETCH_DURING_ROUND = 7
const STORAGE_KEY = 'charades-espanol-state-v1'

type PersistedGameState = {
  language: Language
  showBothLanguages: boolean
  categoryEnabled: Record<Category, boolean>
  roundDuration: number
  skipUnlockSeconds: number
  scoreLimit: number
  activeTeam: number
  isRoundActive: boolean
  timeLeft: number
  roundElapsedSeconds: number
  roundPoints: number
  teamScores: number[]
  turnsPlayed: number[]
  roundNumber: number
  winner: number | null
  suddenDeathTeam: number | null
  usedWordKeys: string[]
  photoDeck: PhotoCard[]
  roundHistory: RoundResult[]
  statusMessage: string
  savedAt: number
}

const CATEGORY_LABELS: Record<Category, string> = {
  animals: 'Animals / Animales',
  movies: 'Movies / Peliculas',
  actions: 'Actions / Acciones',
  food: 'Food / Comida',
  sports: 'Sports / Deportes',
}

const ANIMAL_WORDS: WordEntry[] = ANIMALS_100.map((word) => ({ category: 'animals', en: word.en, es: word.es }))
const ACTION_WORDS: WordEntry[] = ACTIONS_100.map((word) => ({ category: 'actions', en: word.en, es: word.es }))
const FOOD_WORDS: WordEntry[] = FOODS_200.map((word) => ({ category: 'food', en: word.en, es: word.es }))
const SPORTS_WORDS: WordEntry[] = [
  { category: 'sports', en: 'Soccer', es: 'Futbol' },
  { category: 'sports', en: 'Basketball', es: 'Baloncesto' },
  { category: 'sports', en: 'Tennis', es: 'Tenis' },
  { category: 'sports', en: 'Baseball', es: 'Beisbol' },
]

const MOVIE_WORDS: WordEntry[] = TOP_100_MOVIES.map((title) => ({
  category: 'movies',
  en: title,
  es: title,
}))

const WORDS: WordEntry[] = [...ANIMAL_WORDS, ...ACTION_WORDS, ...FOOD_WORDS, ...SPORTS_WORDS, ...MOVIE_WORDS]

const shuffle = <T,>(list: T[]): T[] => {
  const items = [...list]
  for (let i = items.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

const isPhotoUrl = (url: string) => {
  const lower = url.toLowerCase()
  return lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.png') || lower.endsWith('.webp')
}

const fetchPhotoForTerm = async (term: string): Promise<string | null> => {
  const searches = [`${term} photograph`, term]

  for (const query of searches) {
    const url = new URL('https://commons.wikimedia.org/w/api.php')
    url.searchParams.set('action', 'query')
    url.searchParams.set('format', 'json')
    url.searchParams.set('origin', '*')
    url.searchParams.set('generator', 'search')
    url.searchParams.set('gsrnamespace', '6')
    url.searchParams.set('gsrsearch', `${query} filetype:bitmap`)
    url.searchParams.set('gsrlimit', '8')
    url.searchParams.set('prop', 'imageinfo')
    url.searchParams.set('iiprop', 'url')
    url.searchParams.set('iiurlwidth', '640')

    const response = await fetch(url)
    if (!response.ok) {
      continue
    }

    const data = (await response.json()) as CommonsResponse
    const pages = data.query?.pages ? Object.values(data.query.pages) : []

    for (const page of pages) {
      const imageUrl = page.imageinfo?.[0]?.thumburl ?? page.imageinfo?.[0]?.url
      if (imageUrl && isPhotoUrl(imageUrl)) {
        return imageUrl
      }
    }
  }

  return null
}

function App() {
  const location = useLocation()
  const navigate = useNavigate()
  const [language, setLanguage] = useState<Language>('es')
  const [showBothLanguages, setShowBothLanguages] = useState(false)
  const [categoryEnabled, setCategoryEnabled] = useState<Record<Category, boolean>>({
    animals: true,
    movies: true,
    actions: true,
    food: true,
    sports: true,
  })

  const [roundDuration, setRoundDuration] = useState(120)
  const [skipUnlockSeconds, setSkipUnlockSeconds] = useState(10)
  const [scoreLimit, setScoreLimit] = useState(10)
  const [activeTeam, setActiveTeam] = useState(0)

  const [isRoundActive, setIsRoundActive] = useState(false)
  const [timeLeft, setTimeLeft] = useState(roundDuration)
  const [roundElapsedSeconds, setRoundElapsedSeconds] = useState(0)
  const [roundPoints, setRoundPoints] = useState(0)
  const [teamScores, setTeamScores] = useState([0, 0])
  const [turnsPlayed, setTurnsPlayed] = useState([0, 0])
  const [roundNumber, setRoundNumber] = useState(1)
  const [winner, setWinner] = useState<number | null>(null)
  const [suddenDeathTeam, setSuddenDeathTeam] = useState<number | null>(null)

  const [photoDeck, setPhotoDeck] = useState<PhotoCard[]>([])
  const [usedWordKeys, setUsedWordKeys] = useState<string[]>([])
  const [roundHistory, setRoundHistory] = useState<RoundResult[]>([])
  const [statusMessage, setStatusMessage] = useState('Loading photo words...')
  const [isLoadingPhotos, setIsLoadingPhotos] = useState(false)
  const [isWinDialogOpen, setIsWinDialogOpen] = useState(false)
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false)
  const [isEndRoundConfirmOpen, setIsEndRoundConfirmOpen] = useState(false)
  const [hasHydrated, setHasHydrated] = useState(false)

  const loadingPhotosRef = useRef(false)
  const photoDeckRef = useRef<PhotoCard[]>([])
  const usedWordKeysRef = useRef<Set<string>>(new Set())
  const previousWinnerRef = useRef<number | null>(null)

  const gameTotalPoints = teamScores[0] + teamScores[1]

  const activeEntries = useMemo(() => {
    const enabledCategories = Object.entries(categoryEnabled)
      .filter(([, value]) => value)
      .map(([key]) => key as Category)

    return WORDS.filter((entry) => enabledCategories.includes(entry.category))
  }, [categoryEnabled])

  const entryByEnglish = useMemo(() => {
    return new Map(WORDS.map((entry) => [entry.en, entry]))
  }, [])

  const currentCard = photoDeck[0] ?? null
  const currentEntry = currentCard ? entryByEnglish.get(currentCard.key) : undefined
  const currentWord = currentCard
    ? showBothLanguages && currentEntry
      ? `${currentEntry.en} / ${currentEntry.es}`
      : (currentEntry?.[language] ?? currentCard.key)
    : statusMessage
  const currentCategory = currentEntry ? CATEGORY_LABELS[currentEntry.category] : null
  const visibleWord = isRoundActive ? currentWord : language === 'es' ? 'Presiona Start Round' : 'Press Start Round'

  const canSkip = isRoundActive && roundElapsedSeconds >= skipUnlockSeconds
  const skipCountdown = Math.max(skipUnlockSeconds - roundElapsedSeconds, 0)

  useEffect(() => {
    photoDeckRef.current = photoDeck
  }, [photoDeck])

  useEffect(() => {
    usedWordKeysRef.current = new Set(usedWordKeys)
  }, [usedWordKeys])

  useEffect(() => {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      setHasHydrated(true)
      return
    }

    try {
      const parsed = JSON.parse(raw) as PersistedGameState
      setLanguage(parsed.language)
      setShowBothLanguages(parsed.showBothLanguages ?? false)
      setCategoryEnabled(parsed.categoryEnabled)
      setRoundDuration(parsed.roundDuration)
      setSkipUnlockSeconds(parsed.skipUnlockSeconds ?? 10)
      setScoreLimit(parsed.scoreLimit)
      setActiveTeam(parsed.activeTeam)
      setRoundElapsedSeconds(parsed.roundElapsedSeconds ?? 0)
      setRoundPoints(parsed.roundPoints)
      setTeamScores(parsed.teamScores)
      setTurnsPlayed(parsed.turnsPlayed ?? [0, 0])
      setRoundNumber(parsed.roundNumber)
      setWinner(parsed.winner)
      setSuddenDeathTeam(parsed.suddenDeathTeam ?? null)
      setRoundHistory(parsed.roundHistory)
      setStatusMessage(parsed.statusMessage)
      setPhotoDeck(parsed.photoDeck)
      setUsedWordKeys(parsed.usedWordKeys ?? [])
      photoDeckRef.current = parsed.photoDeck
      usedWordKeysRef.current = new Set(parsed.usedWordKeys ?? [])

      if (parsed.isRoundActive) {
        const elapsed = Math.floor((Date.now() - parsed.savedAt) / 1000)
        const adjustedTimeLeft = Math.max(0, parsed.timeLeft - elapsed)
        const adjustedElapsed = (parsed.roundElapsedSeconds ?? 0) + elapsed
        if (adjustedTimeLeft > 0) {
          setIsRoundActive(true)
          setTimeLeft(adjustedTimeLeft)
          setRoundElapsedSeconds(adjustedElapsed)
        } else {
          setIsRoundActive(false)
          setTimeLeft(parsed.roundDuration)
          setRoundElapsedSeconds(0)
          setStatusMessage('Round over')
        }
      } else {
        setIsRoundActive(false)
        setTimeLeft(parsed.timeLeft)
      }
    } catch {
      window.localStorage.removeItem(STORAGE_KEY)
    } finally {
      setHasHydrated(true)
    }
  }, [])

  const buildPhotoBatch = useCallback(
    async (wanted: number, candidates: WordEntry[], excludedKeys: Set<string>): Promise<PhotoCard[]> => {
      const batch: PhotoCard[] = []

      for (const entry of candidates) {
        if (batch.length >= wanted) {
          break
        }

        if (excludedKeys.has(entry.en)) {
          continue
        }

        const imageUrl = await fetchPhotoForTerm(entry.en)
        if (!imageUrl) {
          continue
        }

        batch.push({ key: entry.en, imageUrl })
        excludedKeys.add(entry.en)
      }

      return batch
    },
    [],
  )

  const topUpDeck = useCallback(
    async (minimumSize: number): Promise<number> => {
      if (loadingPhotosRef.current || activeEntries.length === 0) {
        return 0
      }

      const existingDeck = photoDeckRef.current
      const needed = minimumSize - existingDeck.length
      if (needed <= 0) {
        return 0
      }

      loadingPhotosRef.current = true
      setIsLoadingPhotos(true)

      try {
        const excludedKeys = new Set(existingDeck.map((card) => card.key))

        const freshCandidates = shuffle(
          activeEntries.filter((entry) => !excludedKeys.has(entry.en) && !usedWordKeysRef.current.has(entry.en)),
        )
        const freshCards = await buildPhotoBatch(needed, freshCandidates, excludedKeys)

        let newCards = freshCards
        if (newCards.length < needed) {
          // Recycle only if we do not have enough fresh words left.
          const recycleCandidates = shuffle(activeEntries.filter((entry) => !excludedKeys.has(entry.en)))
          const recycledCards = await buildPhotoBatch(needed - newCards.length, recycleCandidates, excludedKeys)
          newCards = [...newCards, ...recycledCards]
        }

        if (newCards.length > 0) {
          setPhotoDeck((prev) => {
            const merged = [...prev, ...newCards]
            photoDeckRef.current = merged
            return merged
          })
          if (!isRoundActive) {
            setStatusMessage('Ready?')
          }
        } else if (existingDeck.length === 0) {
          setStatusMessage(
            language === 'es'
              ? 'No se encontraron fotos para las palabras seleccionadas'
              : 'No photos found for the selected words',
          )
        }

        return newCards.length
      } finally {
        loadingPhotosRef.current = false
        setIsLoadingPhotos(false)
      }
    },
    [activeEntries.length, buildPhotoBatch, isRoundActive, language],
  )

  const consumeCurrentCard = useCallback(() => {
    setPhotoDeck((prev) => {
      if (prev.length === 0) {
        return prev
      }

      const [current, ...next] = prev
      usedWordKeysRef.current.add(current.key)
      setUsedWordKeys([...usedWordKeysRef.current])
      photoDeckRef.current = next
      return next
    })
  }, [])

  const finishRound = useCallback(() => {
    consumeCurrentCard()

    const updatedTurns = [...turnsPlayed]
    updatedTurns[activeTeam] += 1

    setIsRoundActive(false)
    setRoundHistory((prev) => [...prev, { round: roundNumber, team: activeTeam, points: roundPoints }])
    setTurnsPlayed(updatedTurns)

    const team0 = teamScores[0]
    const team1 = teamScores[1]
    const nextTeam = activeTeam === 0 ? 1 : 0

    // Resolve an already-issued sudden death round immediately after it is played.
    if (suddenDeathTeam !== null) {
      if (team0 === team1) {
        setSuddenDeathTeam(nextTeam)
        setRoundNumber((prev) => prev + 1)
        setActiveTeam(nextTeam)
        setRoundPoints(0)
        setRoundElapsedSeconds(0)
        setTimeLeft(roundDuration)
        setStatusMessage('Tie game. Another sudden death round.')
        return
      }

      setWinner(team0 > team1 ? 0 : 1)
      setSuddenDeathTeam(null)
      setRoundPoints(0)
      setRoundElapsedSeconds(0)
      setTimeLeft(roundDuration)
      setStatusMessage('Game over')
      return
    }

    const reachedLimit = team0 >= scoreLimit || team1 >= scoreLimit
    if (reachedLimit) {
      const turnsAreEven = updatedTurns[0] === updatedTurns[1]

      if (!turnsAreEven) {
        const moreTurnsTeam = updatedTurns[0] > updatedTurns[1] ? 0 : 1
        const fewerTurnsTeam = moreTurnsTeam === 0 ? 1 : 0

        if (teamScores[moreTurnsTeam] > teamScores[fewerTurnsTeam]) {
          setSuddenDeathTeam(fewerTurnsTeam)
          setRoundNumber((prev) => prev + 1)
          setActiveTeam(fewerTurnsTeam)
          setRoundPoints(0)
          setRoundElapsedSeconds(0)
          setTimeLeft(roundDuration)
          setStatusMessage(`${TEAM_NAMES[fewerTurnsTeam]} gets a sudden death round.`)
          return
        }
      }

      if (team0 === team1) {
        setSuddenDeathTeam(nextTeam)
        setRoundNumber((prev) => prev + 1)
        setActiveTeam(nextTeam)
        setRoundPoints(0)
        setRoundElapsedSeconds(0)
        setTimeLeft(roundDuration)
        setStatusMessage('Tie game. Sudden death round.')
        return
      }

      setWinner(team0 > team1 ? 0 : 1)
      setRoundPoints(0)
      setRoundElapsedSeconds(0)
      setTimeLeft(roundDuration)
      setStatusMessage('Game over')
      return
    }

    setRoundNumber((prev) => prev + 1)
    setActiveTeam(nextTeam)
    setRoundPoints(0)
    setRoundElapsedSeconds(0)
    setTimeLeft(roundDuration)
    setStatusMessage('Round over')
  }, [activeTeam, consumeCurrentCard, roundDuration, roundNumber, roundPoints, scoreLimit, suddenDeathTeam, teamScores, turnsPlayed])

  useEffect(() => {
    if (!hasHydrated) {
      return
    }

    const payload: PersistedGameState = {
      language,
      showBothLanguages,
      categoryEnabled,
      roundDuration,
      skipUnlockSeconds,
      scoreLimit,
      activeTeam,
      isRoundActive,
      timeLeft,
      roundElapsedSeconds,
      roundPoints,
      teamScores,
      turnsPlayed,
      roundNumber,
      winner,
      suddenDeathTeam,
      usedWordKeys,
      photoDeck,
      roundHistory,
      statusMessage,
      savedAt: Date.now(),
    }

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
  }, [
    activeTeam,
    categoryEnabled,
    hasHydrated,
    isRoundActive,
    language,
    showBothLanguages,
    photoDeck,
    roundDuration,
    skipUnlockSeconds,
    roundHistory,
    roundNumber,
    roundElapsedSeconds,
    roundPoints,
    scoreLimit,
    statusMessage,
    suddenDeathTeam,
    teamScores,
    timeLeft,
    turnsPlayed,
    usedWordKeys,
    winner,
  ])

  useEffect(() => {
    if (!isRoundActive) {
      return
    }

    const timer = window.setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer)
          finishRound()
          return 0
        }
        setRoundElapsedSeconds((elapsed) => elapsed + 1)
        return prev - 1
      })
    }, 1000)

    return () => window.clearInterval(timer)
  }, [finishRound, isRoundActive])

  useEffect(() => {
    if (!hasHydrated) {
      return
    }

    if (!isRoundActive && winner === null && photoDeck.length < PREFETCH_BEFORE_ROUND && activeEntries.length > 0) {
      void topUpDeck(PREFETCH_BEFORE_ROUND)
    }
  }, [activeEntries.length, hasHydrated, isRoundActive, photoDeck.length, topUpDeck, winner])

  useEffect(() => {
    if (!hasHydrated) {
      return
    }

    if (isRoundActive && photoDeck.length < PREFETCH_LOW_WATER) {
      void topUpDeck(PREFETCH_DURING_ROUND)
    }
  }, [hasHydrated, isRoundActive, photoDeck.length, topUpDeck])

  useEffect(() => {
    if (!hasHydrated) {
      return
    }

    if (activeEntries.length === 0) {
      setPhotoDeck([])
      setStatusMessage(language === 'es' ? 'Activa al menos una categoria' : 'Enable at least one category')
      return
    }

    if (isRoundActive) {
      return
    }

    const allowedKeys = new Set(activeEntries.map((entry) => entry.en))
    setPhotoDeck((prev) => {
      const filtered = prev.filter((card) => allowedKeys.has(card.key))
      photoDeckRef.current = filtered
      return filtered
    })

    if (photoDeckRef.current.length < PREFETCH_BEFORE_ROUND) {
      setStatusMessage('Loading photo words...')
      void topUpDeck(PREFETCH_BEFORE_ROUND)
    }
  }, [activeEntries, hasHydrated, isRoundActive, language, topUpDeck])

  const startRound = async () => {
    if (activeEntries.length === 0) {
      setStatusMessage(language === 'es' ? 'Activa al menos una categoria' : 'Enable at least one category')
      return
    }

    if (winner !== null) {
      return
    }

    if (photoDeckRef.current.length === 0) {
      const loaded = await topUpDeck(PREFETCH_BEFORE_ROUND)
      if (loaded === 0 && photoDeckRef.current.length === 0) {
        setStatusMessage(
          language === 'es' ? 'No hay suficientes palabras con fotos para iniciar' : 'Not enough photo words to start',
        )
        return
      }
    }

    setPhotoDeck((prev) => {
      const shuffled = shuffle(prev)
      photoDeckRef.current = shuffled
      return shuffled
    })

    setRoundPoints(0)
    setRoundElapsedSeconds(0)
    setIsRoundActive(true)
    setTimeLeft(roundDuration)
    setStatusMessage('')
  }

  const handleCorrect = () => {
    if (!isRoundActive || !currentCard) {
      return
    }

    setRoundPoints((prev) => prev + 1)

    setTeamScores((prev) => {
      const updated = [...prev]
      updated[activeTeam] += 1
      return updated
    })

    setTimeLeft((prev) => (prev < 15 ? 15 : prev))
    consumeCurrentCard()

    if (photoDeck.length < PREFETCH_LOW_WATER) {
      setStatusMessage(language === 'es' ? 'Cargando mas fotos...' : 'Loading more photos...')
      void topUpDeck(PREFETCH_DURING_ROUND)
    }
  }

  const handleSkip = () => {
    if (!canSkip || !currentCard) {
      return
    }

    consumeCurrentCard()

    if (photoDeck.length < PREFETCH_LOW_WATER) {
      setStatusMessage(language === 'es' ? 'Cargando mas fotos...' : 'Loading more photos...')
      void topUpDeck(PREFETCH_DURING_ROUND)
    }
  }

  const handleResetGame = () => {
    setTeamScores([0, 0])
    setTurnsPlayed([0, 0])
    setRoundHistory([])
    setRoundNumber(1)
    setWinner(null)
    setSuddenDeathTeam(null)
    setActiveTeam(0)
    setRoundPoints(0)
    setRoundElapsedSeconds(0)
    setIsRoundActive(false)
    setTimeLeft(roundDuration)
    setPhotoDeck([])
    setUsedWordKeys([])
    setStatusMessage('Loading photo words...')
    setIsWinDialogOpen(false)
    void topUpDeck(PREFETCH_BEFORE_ROUND)
  }

  const isGamePage = location.pathname === '/game'

  useEffect(() => {
    if (!hasHydrated) {
      return
    }

    const justWon = winner !== null && previousWinnerRef.current === null
    previousWinnerRef.current = winner

    if (!justWon) {
      return
    }

    setIsWinDialogOpen(true)

    const end = Date.now() + 2600
    const colors = ['#f97316', '#facc15', '#22c55e', '#0ea5e9']

    const frame = () => {
      confetti({
        particleCount: 4,
        angle: 60,
        spread: 60,
        origin: { x: 0 },
        colors,
      })
      confetti({
        particleCount: 4,
        angle: 120,
        spread: 60,
        origin: { x: 1 },
        colors,
      })

      if (Date.now() < end) {
        requestAnimationFrame(frame)
      }
    }

    frame()
  }, [hasHydrated, winner])

  return (
    <main className="mx-auto flex min-h-screen max-w-6xl flex-col gap-6 p-4 md:p-8">
      {isGamePage ? (
        <>
          <div className="sticky top-2 z-10 rounded-xl border bg-card/95 p-3 shadow-sm backdrop-blur">
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => void startRound()} disabled={isRoundActive || winner !== null || isLoadingPhotos}>
                {suddenDeathTeam !== null ? 'Start Sudden Death' : 'Start Round'} ({TEAM_NAMES[activeTeam]})
              </Button>
              <Button onClick={() => setIsEndRoundConfirmOpen(true)} disabled={!isRoundActive} variant="ghost">
                End Round
              </Button>
              <Button onClick={() => setIsResetConfirmOpen(true)} variant="destructive">
                Reset Game
              </Button>
              <Button onClick={() => navigate('/')} variant="outline" className="ml-auto">
                Settings
              </Button>
            </div>
          </div>

          <section className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
            <Card className="border-2 border-primary/25">
              <CardHeader>
                <CardTitle className="text-xl">Game Board</CardTitle>
                <CardDescription>
                  Skip unlocks after {skipUnlockSeconds}s. Correct answer adds points and restores timer to 15s minimum.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  {TEAM_NAMES.map((team, index) => (
                    <div
                      key={team}
                      className={`rounded-lg border p-3 ${index === activeTeam ? 'border-primary bg-primary/10' : 'border-border'}`}
                    >
                      <p className="font-semibold">{team}</p>
                      <p className="text-2xl font-bold">{teamScores[index]}</p>
                      <p className="text-xs text-muted-foreground">Turns: {turnsPlayed[index]}</p>
                    </div>
                  ))}
                </div>

                <div className="grid grid-cols-2 gap-2 text-center md:grid-cols-5">
                  <div className="rounded-lg border p-2">
                    <p className="text-xs uppercase text-muted-foreground">Total</p>
                    <p className="text-base font-bold">{gameTotalPoints}</p>
                  </div>
                  <div className="rounded-lg border p-2">
                    <p className="text-xs uppercase text-muted-foreground">Round</p>
                    <p className="text-base font-bold">#{roundNumber}</p>
                  </div>
                  <div className="rounded-lg border p-2">
                    <p className="text-xs uppercase text-muted-foreground">Time</p>
                    <p className="text-base font-bold">{timeLeft}s</p>
                  </div>
                  <div className="rounded-lg border p-2">
                    <p className="text-xs uppercase text-muted-foreground">Points</p>
                    <p className="text-base font-bold">{roundPoints}</p>
                  </div>
                  <div className="rounded-lg border p-2">
                    <p className="text-xs uppercase text-muted-foreground">Skip</p>
                    <p className="text-base font-bold">{canSkip ? (language === 'es' ? 'Listo' : 'Ready') : `${skipCountdown}s`}</p>
                  </div>
                </div>

                <div className="rounded-xl border bg-muted/35 p-3 text-center">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Word</p>
                  <p className="mt-2 text-3xl font-extrabold leading-tight">{visibleWord}</p>
                  {isRoundActive && currentCategory ? (
                    <p className="mt-2 text-sm font-semibold text-muted-foreground">Category: {currentCategory}</p>
                  ) : null}
                  {isRoundActive && currentCard ? (
                    <img
                      src={currentCard.imageUrl}
                      alt={currentWord}
                      className="mx-auto mt-3 h-44 w-full max-w-md rounded-lg border object-cover"
                    />
                  ) : (
                    <div className="mx-auto mt-3 flex h-44 w-full max-w-md items-center justify-center rounded-lg border bg-background text-sm text-muted-foreground">
                      {isLoadingPhotos
                        ? 'Loading image cards...'
                        : language === 'es'
                          ? 'Imagen oculta hasta iniciar la ronda'
                          : 'Image hidden until round starts'}
                    </div>
                  )}
                </div>

                {winner !== null ? (
                  <div className="rounded-lg border border-primary bg-primary/10 p-3 text-center text-sm font-semibold">
                    {TEAM_NAMES[winner]} wins at {teamScores[winner]} points.
                  </div>
                ) : suddenDeathTeam !== null ? (
                  <div className="rounded-lg border border-primary bg-primary/10 p-3 text-center text-sm font-semibold">
                    Sudden death: {TEAM_NAMES[suddenDeathTeam]} round.
                  </div>
                ) : null}

                <div className="grid gap-2 sm:grid-cols-2">
                  <Button onClick={handleCorrect} disabled={!isRoundActive || !currentCard} variant="secondary" size="lg" className="h-16 text-lg">
                    Correct Guess (+1)
                  </Button>
                  <Button onClick={handleSkip} disabled={!canSkip || !currentCard} variant="outline" size="lg" className="h-16 text-lg">
                    Skip {canSkip ? '' : `(in ${skipCountdown}s)`}
                  </Button>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-lg">Round History</CardTitle>
                <CardDescription>Points scored each round by team.</CardDescription>
              </CardHeader>
              <CardContent>
                {roundHistory.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No completed rounds yet.</p>
                ) : (
                  <div className="grid max-h-[470px] gap-2 overflow-auto pr-1">
                    {roundHistory.map((entry) => (
                      <div key={`${entry.round}-${entry.team}`} className="rounded-md border p-3 text-sm">
                        <p className="font-semibold">Round {entry.round}</p>
                        <p>{TEAM_NAMES[entry.team]}</p>
                        <p className="text-muted-foreground">Points: {entry.points}</p>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </section>
        </>
      ) : (
        <>
          <Card className="border-2 border-primary/20 bg-card/90 backdrop-blur-sm">
            <CardHeader>
              <CardTitle className="text-3xl">Charades / Charadas</CardTitle>
              <CardDescription>
                Configure game settings, then continue to the game page to play.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="round-duration">Round time (seconds)</Label>
                  <Input
                    id="round-duration"
                    type="number"
                    min={30}
                    value={roundDuration}
                    onChange={(event) => {
                      const next = Number(event.target.value)
                      if (Number.isFinite(next) && next >= 30) {
                        setRoundDuration(next)
                        if (!isRoundActive) {
                          setTimeLeft(next)
                        }
                      }
                    }}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="skip-unlock">Skip unlock (seconds)</Label>
                  <Input
                    id="skip-unlock"
                    type="number"
                    min={0}
                    value={skipUnlockSeconds}
                    onChange={(event) => {
                      const next = Number(event.target.value)
                      if (Number.isFinite(next) && next >= 0) {
                        setSkipUnlockSeconds(next)
                      }
                    }}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="score-limit">Score limit</Label>
                  <Input
                    id="score-limit"
                    type="number"
                    min={1}
                    value={scoreLimit}
                    onChange={(event) => {
                      const next = Number(event.target.value)
                      if (Number.isFinite(next) && next >= 1) {
                        setScoreLimit(next)
                      }
                    }}
                  />
                </div>
              </div>

              <div className="space-y-3 rounded-lg border bg-secondary/30 p-4">
                <div className="flex items-center justify-between">
                  <Label htmlFor="language-toggle" className="font-semibold">
                    Language
                  </Label>
                  <div className="flex items-center gap-2">
                    <Badge variant={language === 'en' ? 'default' : 'secondary'}>EN</Badge>
                    <Switch
                      id="language-toggle"
                      checked={language === 'es'}
                      onCheckedChange={(checked) => setLanguage(checked ? 'es' : 'en')}
                    />
                    <Badge variant={language === 'es' ? 'default' : 'secondary'}>ES</Badge>
                  </div>
                </div>
                <div className="flex items-center justify-between">
                  <Label htmlFor="show-both-toggle" className="font-semibold">
                    Show both (EN/ES)
                  </Label>
                  <Switch id="show-both-toggle" checked={showBothLanguages} onCheckedChange={setShowBothLanguages} />
                </div>
                <p className="text-sm text-muted-foreground">Toggle words between English and Spanish at any time.</p>
              </div>

              <div className="space-y-3 rounded-lg border p-4">
                <p className="text-sm font-semibold">Categories</p>
                <div className="grid gap-3 sm:grid-cols-2">
                  {(Object.keys(CATEGORY_LABELS) as Category[]).map((category) => (
                    <div key={category} className="flex items-center justify-between gap-3 rounded-md border px-3 py-2">
                      <Label htmlFor={category}>{CATEGORY_LABELS[category]}</Label>
                      <Switch
                        id={category}
                        checked={categoryEnabled[category]}
                        disabled={isRoundActive}
                        onCheckedChange={(checked) => {
                          setCategoryEnabled((prev) => ({
                            ...prev,
                            [category]: checked,
                          }))
                        }}
                      />
                    </div>
                  ))}
                </div>
                {isRoundActive ? (
                  <p className="text-xs text-muted-foreground">Category toggles are locked during an active round.</p>
                ) : null}
              </div>
            </CardContent>
          </Card>

          <Card className="border-2 border-primary/25">
            <CardHeader>
              <CardTitle className="text-xl">Ready To Play</CardTitle>
              <CardDescription>Open the game page to run rounds with your saved settings.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                {TEAM_NAMES.map((team, index) => (
                  <div
                    key={team}
                    className={`rounded-lg border p-3 ${index === activeTeam ? 'border-primary bg-primary/10' : 'border-border'}`}
                  >
                    <p className="font-semibold">{team}</p>
                    <p className="text-2xl font-bold">{teamScores[index]}</p>
                    <p className="text-xs text-muted-foreground">Turns: {turnsPlayed[index]}</p>
                  </div>
                ))}
              </div>
              <Button onClick={() => navigate('/game')} disabled={activeEntries.length === 0} className="w-full">
                Go To Game
              </Button>
            </CardContent>
          </Card>
        </>
      )}

      <Dialog open={isWinDialogOpen} onOpenChange={setIsWinDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{winner !== null ? `${TEAM_NAMES[winner]} wins!` : 'Game finished'}</DialogTitle>
            <DialogDescription>
              {winner !== null ? `${TEAM_NAMES[winner]} reached ${teamScores[winner]} points.` : 'The game is over.'}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsWinDialogOpen(false)}>
              Close
            </Button>
            <Button onClick={handleResetGame}>Restart Game</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isEndRoundConfirmOpen} onOpenChange={setIsEndRoundConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>End this round?</DialogTitle>
            <DialogDescription>
              This will end the current round immediately and switch to the next team turn.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsEndRoundConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => {
                setIsEndRoundConfirmOpen(false)
                finishRound()
              }}
            >
              End Round
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={isResetConfirmOpen} onOpenChange={setIsResetConfirmOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reset game?</DialogTitle>
            <DialogDescription>
              This clears scores, round history, and current round progress.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsResetConfirmOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                setIsResetConfirmOpen(false)
                handleResetGame()
              }}
            >
              Reset Game
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  )
}

export default App
