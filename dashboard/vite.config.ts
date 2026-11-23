import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'
import { exec } from 'node:child_process'
import { promisify } from 'node:util'

const execAsync = promisify(exec)

function gitPushPlugin(): Plugin {
  return {
    name: 'git-push-plugin',
    configureServer(server) {
      server.middlewares.use('/api/push-yaml', (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405
          res.end(JSON.stringify({ error: 'Method not allowed' }))
          return
        }

        let body = ''
        req.on('data', (chunk) => {
          body += chunk
        })

        req.on('end', async () => {
          try {
            const data = JSON.parse(body || '{}')
            const { yamlContent, audienceName } = data

            if (!yamlContent) {
              res.statusCode = 400
              res.end(JSON.stringify({ success: false, error: 'yamlContent is required' }))
              return
            }

            // Sanitize audienceName for filename
            const cleanName = (audienceName || 'custom_audience')
              .trim()
              .replace(/[^a-zA-Z0-9_-]/g, '_')
              .replace(/_+/g, '_')
            const filename = `${cleanName}.yml`

            // The root repository is one directory level above dashboard/
            const repoRoot = path.resolve(import.meta.dirname, '..')
            const requestsDir = path.join(repoRoot, 'requests')

            if (!fs.existsSync(requestsDir)) {
              fs.mkdirSync(requestsDir, { recursive: true })
            }

            const targetFilePath = path.join(requestsDir, filename)
            fs.writeFileSync(targetFilePath, yamlContent, 'utf-8')

            // Execute Git commands: git add, commit, push to dev branch
            const gitCommands = [
              `git add "requests/${filename}"`,
              `git commit -m "Add audience request: ${cleanName} (${filename})"`,
              `git push origin dev`
            ].join(' && ')

            try {
              await execAsync(gitCommands, { cwd: repoRoot })
            } catch (gitErr: any) {
              // If there is nothing new to commit (content identical), push anyway to ensure remote is up-to-date
              if (gitErr.stdout && gitErr.stdout.includes('nothing to commit')) {
                await execAsync('git push origin dev', { cwd: repoRoot })
              } else {
                console.error('Git push execution error:', gitErr)
                throw gitErr
              }
            }

            res.setHeader('Content-Type', 'application/json')
            res.statusCode = 200
            res.end(
              JSON.stringify({
                success: true,
                filename,
                branch: 'dev',
                folder: 'requests',
                message: `YAML pushed to dev branch under requests/${filename}`,
              })
            )
          } catch (err: any) {
            console.error('Error handling /api/push-yaml:', err)
            res.setHeader('Content-Type', 'application/json')
            res.statusCode = 500
            res.end(
              JSON.stringify({
                success: false,
                error: err.message || 'Failed to push YAML to git repository',
              })
            )
          }
        })
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), gitPushPlugin()],
})
