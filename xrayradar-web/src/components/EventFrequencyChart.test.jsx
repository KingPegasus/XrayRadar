import { describe, it, expect } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { EventFrequencyChart } from './EventFrequencyChart'

describe('EventFrequencyChart', () => {
  it('returns null when eventFrequency is undefined', () => {
    const { container } = render(<EventFrequencyChart eventFrequency={undefined} />)
    expect(container.firstChild).toBeNull()
  })

  it('returns null when eventFrequency.data is empty', () => {
    const { container } = render(
      <EventFrequencyChart eventFrequency={{ data: [], maxCount: 0, total: 0 }} />
    )
    expect(container.firstChild).toBeNull()
  })

  it('returns null when eventFrequency.data is missing', () => {
    const { container } = render(
      <EventFrequencyChart eventFrequency={{ maxCount: 0, total: 0 }} />
    )
    expect(container.firstChild).toBeNull()
  })

  it('renders chart with data', () => {
    render(
      <EventFrequencyChart
        eventFrequency={{
          data: [['2024-01-01', 5], ['2024-01-02', 3]],
          maxCount: 5,
          total: 8,
        }}
      />
    )
    expect(screen.getByText('Event Frequency')).toBeInTheDocument()
    expect(screen.getByText(/Total: 8 events across 2 days/i)).toBeInTheDocument()
  })

  it('renders chart without title when showTitle is false', () => {
    render(
      <EventFrequencyChart
        eventFrequency={{
          data: [['2024-01-01', 1]],
          maxCount: 1,
          total: 1,
        }}
        showTitle={false}
      />
    )
    expect(screen.queryByText('Event Frequency')).not.toBeInTheDocument()
    expect(screen.getByText(/Total: 1 event across 1 day/i)).toBeInTheDocument()
  })

  it('renders chart with zero-count bar (bar height branch)', () => {
    render(
      <EventFrequencyChart
        eventFrequency={{
          data: [['2024-01-01', 5], ['2024-01-02', 0], ['2024-01-03', 3]],
          maxCount: 5,
          total: 8,
        }}
      />
    )
    expect(screen.getByText(/Total: 8 events across 3 days/i)).toBeInTheDocument()
  })

  it('uses labelStep > 1 when many data points', () => {
    const data = Array.from({ length: 20 }, (_, i) => [`2024-01-${String(i + 1).padStart(2, '0')}`, i % 3])
    render(
      <EventFrequencyChart
        eventFrequency={{
          data,
          maxCount: 2,
          total: 20,
        }}
      />
    )
    expect(screen.getByText(/Total: 20 events across 20 days/i)).toBeInTheDocument()
  })
})

describe('EventFrequencyChart axes and interaction', () => {
  const days = (n, count = () => 0) =>
    Array.from({ length: n }, (_, i) => {
      const d = new Date(Date.UTC(2026, 10, 7 + i))
      return [d.toISOString().slice(0, 10), count(i)]
    })

  it('computes clean y ticks', async () => {
    const { computeYTicks } = await import('./EventFrequencyChart')
    expect(computeYTicks(0)).toEqual([0, 1])
    expect(computeYTicks(7)).toEqual([0, 2, 4, 6, 8])
    expect(computeYTicks(130)).toEqual([0, 50, 100, 150])
  })

  it('labels every 7th day anchored on the last day for 30 days', async () => {
    const { computeLabelIndexes } = await import('./EventFrequencyChart')
    expect([...computeLabelIndexes(30)].sort((a, b) => a - b)).toEqual([1, 8, 15, 22, 29])
    expect(computeLabelIndexes(5).size).toBe(5)
  })

  it('renders full, untruncated date labels', () => {
    render(<EventFrequencyChart eventFrequency={{ data: days(30), maxCount: 0, total: 0 }} />)
    for (const label of ['Nov 8', 'Nov 15', 'Nov 22', 'Nov 29', 'Dec 6']) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0)
    }
    expect(screen.getByText('No events in this period')).toBeInTheDocument()
  })

  it('draws no bar for zero days and shows a tooltip on hover', () => {
    const data = days(30, (i) => (i === 29 ? 7 : 0))
    const { container } = render(<EventFrequencyChart eventFrequency={{ data, maxCount: 7, total: 7 }} />)
    expect(container.querySelectorAll('.freqChartBar')).toHaveLength(1)
    const cols = container.querySelectorAll('.freqChartBarCol')
    fireEvent.mouseEnter(cols[29])
    expect(screen.getByRole('status')).toHaveTextContent('7 events')
    expect(screen.getByRole('status')).toHaveTextContent('Dec 6, 2026')
    expect(screen.getByText(/Peak 7\/day/)).toBeInTheDocument()
  })

  it('supports keyboard reading with arrow keys', () => {
    const data = days(3, (i) => i + 1)
    render(<EventFrequencyChart eventFrequency={{ data, maxCount: 3, total: 6 }} />)
    const plot = screen.getByRole('group')
    fireEvent.keyDown(plot, { key: 'End' })
    expect(screen.getByRole('status')).toHaveTextContent('3 events')
    fireEvent.keyDown(plot, { key: 'ArrowLeft' })
    expect(screen.getByRole('status')).toHaveTextContent('2 events')
    fireEvent.keyDown(plot, { key: 'Home' })
    expect(screen.getByRole('status')).toHaveTextContent('1 event')
    fireEvent.keyDown(plot, { key: 'Escape' })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('selects the most recent day on the first arrow press', () => {
    const data = days(3, (i) => i + 1)
    render(<EventFrequencyChart eventFrequency={{ data, maxCount: 3, total: 6 }} />)
    fireEvent.keyDown(screen.getByRole('group'), { key: 'ArrowLeft' })
    expect(screen.getByRole('status')).toHaveTextContent('3 events')
  })

  it('includes an accessible data table', () => {
    render(<EventFrequencyChart eventFrequency={{ data: days(2, () => 4), maxCount: 4, total: 8 }} />)
    expect(screen.getByRole('table', { name: /Daily event counts/ })).toBeInTheDocument()
  })
})
