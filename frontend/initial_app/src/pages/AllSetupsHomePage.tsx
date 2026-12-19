import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { fetchSetups } from '../api/mockApi'
import SetupCard from '../components/cards/SetupCard'
import Page from '../components/layout/Page'
import type { Setup } from '../types'

function AllSetupsHomePage() {
  const navigate = useNavigate()
  const [setups, setSetups] = useState<Setup[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    fetchSetups().then((data) => {
      if (!cancelled) {
        setSetups(data)
        setLoading(false)
      }
    })
    return () => {
      cancelled = true
    }
  }, [])

  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1>All Setups</h1>
        <button
          type="button"
          onClick={() => navigate('/procedures')}
          className="cursor-pointer rounded-lg border border-border bg-accent px-[1.1rem] py-2 text-[0.9rem] text-white hover:opacity-90"
        >
          Procedures
        </button>
      </div>
      {loading ? (
        <p>Loading setups…</p>
      ) : (
        <div className="mt-5 grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4">
          {setups.map((setup) => (
            <SetupCard key={setup.id} setup={setup} onClick={() => navigate(`/setups/${setup.id}`)} />
          ))}
        </div>
      )}
    </Page>
  )
}

export default AllSetupsHomePage
