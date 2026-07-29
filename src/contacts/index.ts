import { google } from 'googleapis'
import { createServer } from 'node:http'
import { URL } from 'node:url'

const SCOPES = ['https://www.googleapis.com/auth/contacts.readonly']
const REDIRECT_PORT = 3456
const REDIRECT_PATH = '/oauth2callback'

export interface ContactResult {
  name: string
  phoneNumbers: string[]
  emailAddresses: string[]
  resourceName: string
}

export class GoogleContacts {
  private oauth2Client: any
  private refreshToken?: string

  constructor(clientId: string, clientSecret: string, refreshToken?: string) {
    this.oauth2Client = new google.auth.OAuth2({
      clientId,
      clientSecret,
      redirectUri: `http://localhost:${REDIRECT_PORT}${REDIRECT_PATH}`,
    })
    if (refreshToken) {
      this.oauth2Client.setCredentials({ refresh_token: refreshToken })
      this.refreshToken = refreshToken
    }
  }

  getAuthUrl(): string {
    return this.oauth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: SCOPES,
      prompt: 'consent',
    })
  }

  async waitForCode(): Promise<string> {
    return new Promise((resolve, reject) => {
      const server = createServer((req, res) => {
        const url = new URL(req.url!, `http://localhost:${REDIRECT_PORT}`)
        const code = url.searchParams.get('code')
        const error = url.searchParams.get('error')
        if (code) {
          res.writeHead(200, { 'Content-Type': 'text/html' })
          res.end('<html><body><h1>✅ Authorized! Close this tab.</h1></body></html>')
          server.close()
          resolve(code)
        } else if (error) {
          res.writeHead(400, { 'Content-Type': 'text/html' })
          res.end(`<html><body><h1>❌ ${error}</h1></body></html>`)
          server.close()
          reject(new Error(error))
        } else {
          res.writeHead(400)
          res.end('Missing code')
          server.close()
          reject(new Error('Missing authorization code'))
        }
      })
      server.listen(REDIRECT_PORT, () => {
        console.log(`  Waiting for OAuth callback on http://localhost:${REDIRECT_PORT}${REDIRECT_PATH}...`)
      })
      server.on('error', (err: NodeJS.ErrnoException) => {
        if (err.code === 'EADDRINUSE') {
          reject(new Error(`Port ${REDIRECT_PORT} already in use. Close the other process or use a different port.`))
        } else {
          reject(err)
        }
      })
    })
  }

  async setCode(code: string): Promise<string> {
    const { tokens } = await this.oauth2Client.getToken(code)
    this.oauth2Client.setCredentials(tokens)
    if (!tokens.refresh_token) {
      throw new Error('No refresh token received. Make sure to authorize with prompt=consent.')
    }
    this.refreshToken = tokens.refresh_token
    return tokens.refresh_token
  }

  hasRefreshToken(): boolean {
    return !!this.refreshToken
  }

  async search(query: string): Promise<ContactResult[]> {
    const people = google.people({ version: 'v1', auth: this.oauth2Client })
    const res: any = await (people.people as any).searchContacts({
      query,
      personFields: 'names,phoneNumbers,emailAddresses',
      pageSize: 20,
    })
    const results: any[] = res?.data?.results || []
    return results.map((r: any) => {
      const person = r.person || {}
      const nameObj = (person.names || [])[0] || {}
      return {
        name: nameObj.displayName || nameObj.givenName || '',
        phoneNumbers: (person.phoneNumbers || []).map((p: any) => p.value),
        emailAddresses: (person.emailAddresses || []).map((e: any) => e.value),
        resourceName: person.resourceName || '',
      }
    })
  }
}
