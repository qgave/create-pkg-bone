import path from 'node:path'
import { fileURLToPath } from 'node:url'
import fs from 'fs-extra'

export type LicenseType = 'MIT' | 'Apache-2.0' | 'GPL-3.0' | 'ISC' | 'BSD-3-Clause' | 'UNLICENSED' | 'Custom'

export const LICENSES = [
    { title: 'MIT', value: 'MIT' },
    { title: 'Apache 2.0', value: 'Apache-2.0' },
    { title: 'ISC', value: 'ISC' },
    { title: 'GPL 3.0', value: 'GPL-3.0' },
    { title: 'BSD 3-Clause', value: 'BSD-3-Clause' },
    { title: 'UNLICENSED (Proprietary)', value: 'UNLICENSED' },
    { title: 'Custom (I will add it manually)', value: 'Custom' },
] as const

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../templates/default')
const REGISTRY = 'https://registry.npmjs.org'

export async function getLatestVersion(name: string) {
    try {
        const signal = AbortSignal.timeout(3000)
        const res = await fetch(`${REGISTRY}/${name}/latest`, {
            signal,
            headers: { 'User-Agent': 'create-pkg-bone' }
        })

        if (!res.ok) return 'latest'

        const data = await res.json() as { version: string }
        return `^${data.version}`
    } catch {
        return 'latest'
    }
}

export async function getLicense(type: LicenseType, author: string) {
    if (type === 'Custom' || type === 'UNLICENSED') return ''

    try {
        const content = await fs.readFile(path.join(DIST, 'licenses', `${type}.txt`), 'utf-8')
        const year = new Date().getFullYear().toString()
        return content
            .replace(/{{year}}/g, year)
            .replace(/{{author}}/g, author)
    } catch {
        return `License: ${type}\n\nCopyright (c) ${new Date().getFullYear()} ${author}\n`
    }
}
