import { Button, Heading, Text } from '@primer/react'

export default function App() {
  return (
    <main className="app-shell">
      <section className="welcome-card" aria-label="Welcome">
        <Heading as="h1" className="welcome-title">Parauta</Heading>
        <Text as="p" className="welcome-description">
          A notebook for every GitHub issue.
        </Text>
        <Button variant="primary">Get started</Button>
      </section>
    </main>
  )
}
