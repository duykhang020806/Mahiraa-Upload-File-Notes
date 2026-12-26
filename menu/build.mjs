import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
await build({
  entryPoints:['menu/index.tsx'], bundle:true, jsx:'automatic', minify:true,
  outfile:'public/glass-rail.js', legalComments:'inline',
  banner:{js:'/*!\n'+readFileSync('menu/vendor/LICENSE','utf8')+'\n*/'}
})
