import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { packCompressedMpq } from '../../crossover-allraces/tools/pack-mpq.mjs'
import { limitUnitTextures } from '../../crossover-allraces/tools/limit-unit-textures.mjs'

const project = fileURLToPath(new URL('../', import.meta.url))
const install = path.resolve(project,'../..')
const repo = path.resolve(process.env.MODKIT_BLIZZARD_ROOT ?? 'C:/MODDING/modkit-extensions-blizzard')
const fromDist = (p) => import(pathToFileURL(path.join(repo,'starcraft2/dist',p)).href)
const {Sc2DesktopContentSources} = await fromDist('modules/game/battlenet/content-sources/local-content-sources.js')
const {parseDocumentInfo, documentInfoDependencies, writeDocumentInfo} = await fromDist('modules/mod/codecs/document-metadata/core/document-info.js')
const {parseDocumentHeader, replaceDocumentHeaderDependencies} = await fromDist('modules/mod/codecs/document-metadata/core/document-header.js')
const {openMpqArchiveLayer} = await import(pathToFileURL(path.join(repo,'mpq/dist/mpq/layer-node.js')).href)
const workRoot = path.resolve(process.env.SCEVO_WORK_ROOT ?? 'E:/MKTEMP')
await mkdir(workRoot,{recursive:true})
const work = await mkdtemp(path.join(workRoot,'scevo-assets-build-'))
const dist = path.join(project,'dist')
const sharedRoot = path.join(install,'Mods/crossover-library/dist')
const sharedDependency = 'file:Mods/crossover-library/dist/RTSShared.SC2Mod'
const output = 'scevo-assets.SC2Mod'
const sourcePackage = 'Mods/crossover-broodwar/assets/'+output
const options = {maxArchiveBytes:1024**3,maxEntryBytes:256*1024**2,maxEntries:32768}
const gameKey = p => p.replace(/^Base\.SC2Assets\//i,'').toLowerCase()
const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const sharedReport = JSON.parse(await readFile(path.join(sharedRoot,'RTSShared.build.json'),'utf8'))
const shared = new Map(sharedReport.assets.map(a=>[gameKey(a.path),a]))
const sharedArchive = await openMpqArchiveLayer(path.join(sharedRoot,'RTSShared.SC2Mod'),options)
const sources = new Sc2DesktopContentSources({
  installationDirectory:install, documentsDirectory:work, battleNetCacheDirectory:work,
  sc2MapsCacheDirectory:work,cascOnline:false
})
const contexts = []
const members = new Map(), selected = new Map(), sharedOmissions = [], sharedOverrides = [], sourceOverrides = []
try {
  const ctx = await sources.openModContext({schemaVersion:1,target:{sourceId:'local:installation',path:sourcePackage}})
  contexts.push(ctx)
  assert.deepEqual(ctx.unresolved,[])
  const layers = ctx.layers.filter(layer=>/^scevo-assets.*\.sc2mod$/i.test(layer.displayName))
  assert.equal(layers.length,5)
  assert.equal(layers.at(-1).sourcePath.toLowerCase(),sourcePackage.toLowerCase())
  const tags = new Set()
  const skip = /^(DocumentInfo|DocumentHeader|ComponentList\.SC2Components|PreloadAssetDB\.txt|[^/]+\.version|\((listfile|attributes|signature)\))$/i
  const put = (path,bytes) => members.set(path.toLowerCase(),{path,bytes:Buffer.from(bytes)})
  for(const layer of layers) {
    const components = Buffer.from(await ctx.read(layer.id,'ComponentList.SC2Components',1024**2)).toString('utf8')
    for(const tag of components.match(/<DataComponent\b[^>]*>[^<]*<\/DataComponent>/g)??[]) tags.add(tag)
    let cursor
    do {
      const page = await ctx.files(layer.id,{limit:4096,...(cursor===undefined?{}:{cursor})})
      for(const path of page.items) {
        if(skip.test(path)) continue
        const key = path.toLowerCase()
        if(selected.has(key))sourceOverrides.push({path,replaced:selected.get(key).layer.displayName,kept:layer.displayName})
        selected.set(key,{path,layer})
      }
      cursor = page.nextCursor
    } while(cursor!==undefined)
  }
  const own = layers.at(-1)
  const xml = parseDocumentInfo(Buffer.from(await ctx.read(own.id,'DocumentInfo',1024**2)).toString('utf8'))
  const mergedInputs = new Set(layers.map(l=>l.sourcePath.toLowerCase()))
  // The source packages name the library sources; the packed file takes both from dist/RTSShared.
  const librarySource = /(?:^|,)file:Mods\/crossover-library\/(?:mods\/RTSShared|assets\/common-assets)\.SC2Mod$/i
  const external = documentInfoDependencies(xml).filter(dep=>!librarySource.test(dep.replaceAll('\\','/')) && !mergedInputs.has(dep.match(/(?:^|,)file:(.+)$/i)?.[1]?.replaceAll('\\','/').toLowerCase()))
  const dependencies = [...new Set([...external,sharedDependency])]
  const dependency = {name:'Dependencies',values:[],children:dependencies.map(value=>({name:'Value',values:[value],children:[]}))}
  put('DocumentInfo',writeDocumentInfo({...xml,root:{...xml.root,children:[...xml.root.children.filter(node=>node.name!=='Dependencies'),dependency]}}))
  put('DocumentHeader',replaceDocumentHeaderDependencies(await ctx.read(own.id,'DocumentHeader',1024**2),dependencies))
  put('ComponentList.SC2Components','<?xml version="1.0" encoding="utf-8"?>\n<Components>\n'+[...tags].map(tag=>'    '+tag).join('\n')+'\n</Components>\n')
  for(const name of ['DocumentInfo.version','GameData.version','GameText.version']) put(name,await ctx.read(own.id,name,1024**2))
  let count = 0
  for(const {path,layer} of selected.values()) {
    const bytes = await ctx.read(layer.id,path,options.maxEntryBytes)
    const sharedFile = shared.get(gameKey(path))
    if(sharedFile) {
      const sourceSha256 = sha(bytes)
      const row = {path,source:layer.displayName,sourceSha256,sharedSha256:sharedFile.sha256}
      if(sourceSha256===sharedFile.sha256 || sharedFile.replaces?.includes(sourceSha256)) {
        assert.equal(sha(await sharedArchive.read(sharedFile.path,options.maxEntryBytes)),sharedFile.sha256,path)
        sharedOmissions.push(row)
        continue
      }
      sharedOverrides.push(row)
    }
    put(path,bytes)
    if(++count%1000===0) console.log('Read SCEvo files',count)
  }
  assert.deepEqual(documentInfoDependencies(parseDocumentInfo(members.get('documentinfo').bytes.toString('utf8'))),dependencies)
  assert.deepEqual(parseDocumentHeader(members.get('documentheader').bytes).dependencies,dependencies)
  await mkdir(dist,{recursive:true})
  const stage = path.join(dist,output+'.'+path.basename(work)+'.tmp')
  const files = [...members.values()]
  const unitTextures = await limitUnitTextures(files,repo)
  console.log('Packing SCEvo',files.length,'files; shared omissions',sharedOmissions.length)
  const bytes = await packCompressedMpq({work,stage,files,openMpqArchiveLayer})
  const report = {output,compression:'zlib',files:files.length,bytes,dependencies,sources:layers.map(l=>l.sourcePath),sourceOverrides,sharedOmissions,sharedOverrides,unitTextures}
  await rename(stage,path.join(dist,output))
  await writeFile(path.join(dist,'scevo-assets.build.json'),JSON.stringify(report,null,2)+'\n')
  console.log('Verified SCEvo',report.files,report.bytes,work)
} finally {
  await sharedArchive.close()
  for(const ctx of contexts) await ctx.dispose()
  await sources.dispose()
}
