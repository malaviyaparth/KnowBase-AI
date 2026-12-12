import { useState } from 'react'
import api from './api/axios.js'
import './App.css'

type Developer = {
  id: number
  name: string
  branch: string
}

function App() {
  const [dev, setDev] = useState<Developer | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const getDev = async () => {
    setLoading(true)
    setError('')

    try {
      const response = await api.get<Developer>('/dev/1')
      setDev(response.data)
    } catch {
      setError('Failed to load developer')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div>
      <h1>KnowBase-AI Developer Details</h1>
      <button onClick={getDev}>
        Get Developer Details
      </button>

      {loading && <p>Loading...</p>}
      {error && <p>Error: {error}</p>}
      {dev && (
        <div>
          <h2>Developer Information</h2>
          <p>ID: {dev.id}</p>
          <p>Name: {dev.name}</p>
          <p>Branch: {dev.branch}</p>
        </div>
      )}
    </div>
  )
}

export default App
