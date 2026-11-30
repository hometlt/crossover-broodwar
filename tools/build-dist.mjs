import fs from 'node:fs/promises'
import path from 'node:path'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { verifyAndInstallData } from './verify-dist-data.mjs'
const toolDir=path.dirname(fileURLToPath(import.meta.url))
const project=path.dirname(toolDir)
const install=path.resolve(project,'../..').split(path.sep).join('/')
const dist=project+'/dist'
const root=path.resolve(process.env.SCEVO_WORK_ROOT ?? 'E:/MKTEMP')
await fs.mkdir(root,{recursive:true})
const work=await fs.mkdtemp(path.join(root,'scevo-merge-'))
const supplied=process.argv[2]
if(process.argv.length>3)throw Error('Usage: node tools/build-dist.mjs [prepared-work-directory]')
const prepared=path.resolve(supplied ?? path.join(install,'Mods','SCEvo-merge-'+path.basename(work)))
if(!supplied)execFileSync(process.execPath,[path.join(toolDir,'prepare-scevo-vanilla-overrides.mjs'),prepared],{stdio:'inherit'})
const manifest=JSON.parse(await fs.readFile(path.join(prepared,'scevo-overrides.json'),'utf8'))
const target=path.join(prepared,'scevo-multi.SC2Mod').split(path.sep).join('/')
assert.equal(path.resolve(manifest.mergeTarget),path.resolve(target))
const repo=path.resolve(process.env.MODKIT_BLIZZARD_ROOT ?? 'C:/MODDING/modkit-extensions-blizzard')
const require=createRequire(path.join(repo,'package.json'))
const imports=[
 ['Sc2DesktopContentSources','starcraft2/modules/game/battlenet/content-sources/local-content-sources.ts'],
 ['exportRetainedChain','starcraft2/modules/mod/codecs/mod/src/retained-chain-export.ts'],
 ['mergePackageComponents, PACKAGE_COMPONENT_PATH','starcraft2/modules/mod/shared/export/package-components.ts'],
 ['parseDocumentInfo, documentInfoDependencies, writeDocumentInfo','starcraft2/modules/mod/codecs/document-metadata/core/document-info.ts'],
 ['parseDocumentHeader, replaceDocumentHeaderDependencies','starcraft2/modules/mod/codecs/document-metadata/core/document-header.ts'],
 ['openMpqFile','mpq/src/mpq/layer-node.ts'],
]
const bundle=path.join(work,'modkit.mjs')
await require('esbuild').build({
 stdin:{contents:imports.map(([names,file])=>'export {'+names+'} from '+JSON.stringify('./'+file)).join('\n'),resolveDir:repo},
 external:['@modkit/blizzard-starcraft2/mod/localization-documents'],
 outfile:bundle,bundle:true,platform:'node',format:'esm',
 banner:{js:"import {createRequire as __createRequire} from 'node:module';const require=__createRequire(import.meta.url);"},
})
const api = await import(pathToFileURL(bundle).href)
const {Sc2DesktopContentSources,exportRetainedChain,mergePackageComponents,PACKAGE_COMPONENT_PATH,
  parseDocumentHeader,replaceDocumentHeaderDependencies,parseDocumentInfo,documentInfoDependencies,writeDocumentInfo,openMpqFile}=api
console.log('Build workspace',work)
const makeSources = () => new Sc2DesktopContentSources({
  installationDirectory:install, sources:[{type:'mods', path:install+'/Mods'}],
  cascOnline:false, cachedMods:[], indexCaches:{s2:{data:false}},
  cacheDirectory:work+'/cache', indexCacheDirectory:path.join(work,'index'),
})
const sources = makeSources()
const options = {maxArchiveBytes: 1024*1024*1024,maxEntries:20000,maxEntryBytes:128*1024*1024}
const assetName = 'scevo-assets.SC2Mod'
const dataName = 'scevo-multi.SC2Mod'
const assetDependency = 'file:Mods/crossover-broodwar/dist/' + assetName
const decoder = new TextDecoder()
const structure = /^(?:DocumentInfo|DocumentHeader|ComponentList\.SC2Components|PreloadAssetDB\.txt|[^/]+\.version|[^/]+\.SC2Data\/(?:GameData(?:\.xml|\/.*\.xml)|LocalizedData\/[^/]+\.txt)|\((?:listfile|attributes|signature)\))$/iu
const report = { outputs:[] }
const context = await sources.openModContext({schemaVersion:1,target,locales:['enUS']})
try {
  console.log('Source chain',context.layers.map(x=>[x.id,x.sourcePath]),context.unresolved)
  assert.deepEqual(context.unresolved,[])
  const names = layers => layers.map(l=>path.basename(l.sourcePath.replaceAll('\\','/')).toLowerCase())
  const assetLayers = context.layers.filter(l=>names([l])[0].startsWith('scevo-assets'))
  const dataLayers = context.layers.filter(l=>['scevo-core.sc2mod','scevo-multi.sc2mod'].includes(names([l])[0]))
  assert.equal(assetLayers.length,5)
  assert.deepEqual(names(dataLayers),['scevo-core.sc2mod','scevo-multi.sc2mod'])
  for (const [index, file] of ['scevo-core.SC2Mod', 'scevo-multi.SC2Mod'].entries()) {
    const layerPath = path.resolve(install, dataLayers[index].sourcePath)
    assert.equal(layerPath.toLowerCase(), path.resolve(prepared, file).toLowerCase())
  }
  const catalog = {query:(request,signal)=>request.question.action==='components'
    ? {revision:request.question.expectedRevision,items:[],complete:true,reasons:[]}
    : context.query({kind:'catalog.page',...request},signal)}
  const componentInputs=[]
  for (const layer of dataLayers) {
    const root = path.isAbsolute(layer.sourcePath) ? layer.sourcePath : install+'/'+layer.sourcePath
    for (const file of await fs.readdir(root,{recursive:true,withFileTypes:true})) {
      if (!file.isFile()) continue
      const source=path.join(file.parentPath,file.name)
      const rel=path.relative(root,source).split(path.sep).join('/')
      if(!PACKAGE_COMPONENT_PATH.test(rel)) continue
      const bytes=await fs.readFile(source)
      componentInputs.push({layerId:layer.id,path:rel,...(/\.(version|dds|tga|png|m3|ogg|wav)$/i.test(rel)?{bytes}:{text:decoder.decode(bytes)})})
    }
  }
  const galaxyWinners=new Map()
  const componentOverrides=[]
  for(const item of componentInputs) {
    if(!item.path.toLowerCase().endsWith('.galaxy')) continue
    const key=item.path.toLowerCase()
    if(galaxyWinners.has(key) && galaxyWinners.get(key).text!==item.text) componentOverrides.push(item.path)
    galaxyWinners.set(key,item)
  }
  console.log('Galaxy path overrides in load order',componentOverrides)
  const components=mergePackageComponents(componentInputs.filter(item=>!item.path.toLowerCase().endsWith('.galaxy') || galaxyWinners.get(item.path.toLowerCase())===item))

  async function build(name,layers) {
    console.log('Exporting',name)
    const exported = await exportRetainedChain(catalog,layers.map(l=>l.id),'raw',undefined,'preserve')
    const bundle = {...exported,files:[...exported.files,...components.files],triggerLibraries:components.libraries,skippedFiles:components.skipped}
    console.log('Export metadata',name,bundle.dependencies,bundle.files.length,bundle.triggerLibraries)
    const dependencies = bundle.dependencies.filter(dep=>!/-assets(?:[-.\w]*)\.sc2mod$/i.test(dep))
    dependencies.push(assetDependency)
    const last = layers.at(-1)
    const header = await context.read(last.id,'DocumentHeader',1048576)
    const info = parseDocumentInfo(decoder.decode(await context.read(last.id,'DocumentInfo',1048576)))
    const node = {name:'Dependencies',values:[],children:dependencies.map(value=>({name:'Value',values:[value],children:[]}))}
    info.root.children = [...info.root.children.filter(c=>c.name!=='Dependencies'),node]
    const entries = new Map(bundle.files.map(file=>[file.path.toLowerCase(),file]))
    entries.set('documentinfo',{path:'DocumentInfo',content:writeDocumentInfo(info)})
    entries.set('documentheader',{path:'DocumentHeader',content:replaceDocumentHeaderDependencies(header,dependencies)})
    const component = {...entries.get('componentlist.sc2components')}
    entries.set('componentlist.sc2components',component)
    const tags = new Set(component.content.match(/<DataComponent\b[^>]*>[^<]*<\/DataComponent>/g) ?? [])
    for (const layer of layers) {
      const original = decoder.decode(await context.read(layer.id,'ComponentList.SC2Components',1048576))
      for (const tag of original.match(/<DataComponent\b[^>]*>[^<]*<\/DataComponent>/g) ?? []) tags.add(tag)
    }
    component.content = '<?xml version="1.0" encoding="utf-8"?>\n<Components>\n' +
      [...tags].map(tag=>'    '+tag).join('\n') + '\n</Components>\n'
    const overrides=[]
    for (const layer of layers) {
      let cursor
      do {
        const page=await context.files(layer.id,{limit:4096,...(cursor===undefined?{}:{cursor})})
        for(const file of page.items) {
          const key=file.toLowerCase()
          if(structure.test(file) || entries.get(key)?.content!==undefined || bundle.skippedFiles?.some(x=>x.path.toLowerCase()===key)) continue
          if(entries.has(key)) overrides.push(file)
          entries.set(key,{path:file,layer})
        }
        cursor=page.nextCursor
      } while(cursor!==undefined)
    }
    const stage=work+'/'+name+'.files'
    await fs.mkdir(stage)
    let count=0
    for(const entry of entries.values()) {
      const dest=path.resolve(stage,entry.path)
      assert.ok(dest.startsWith(path.resolve(stage)+path.sep))
      await fs.mkdir(path.dirname(dest),{recursive:true})
      const bytes=entry.content ?? await context.read(entry.layer.id,entry.path,options.maxEntryBytes)
      await fs.writeFile(dest,bytes,{flag:'wx'})
      if(++count%1000===0) console.log('Staged',name,count)
    }
    const packed=work+'/'+name
    console.log('Packing',name,count)
    const pack=spawnSync('C:/MODDING/references/VovanSC2GameToolkit/tools/mpqcli/mpqcli.exe',
      ['create',stage,'--output',packed,'--game','starcraft2','--compression','2','--compression-next','2'],
      {encoding:'utf8',maxBuffer:32*1024*1024})
    if(pack.status!==0) throw Error('MPQ packing failed: '+(pack.error??pack.stderr??pack.stdout))
    const archive = await openMpqFile(packed,options)
    try {
      const packedFiles=new Set(archive.entries.map(e=>e.path.replaceAll('\\','/').toLowerCase()).filter(p=>!p.startsWith('(')))
      assert.deepEqual(packedFiles,new Set(entries.keys()))
      assert.deepEqual(documentInfoDependencies(parseDocumentInfo(decoder.decode(await archive.read('DocumentInfo')))),dependencies)
      assert.deepEqual(parseDocumentHeader(await archive.read('DocumentHeader')).dependencies,dependencies)
      let checked=0
      for(const entry of entries.values()){
        const expected=await fs.readFile(path.resolve(stage,entry.path))
        assert.ok(expected.equals(await archive.read(entry.path)),entry.path)
        if(++checked%1000===0) console.log('Verified',name,checked)
      }
    } finally {await archive.close()}
    const bytes=(await fs.stat(packed)).size
    report.outputs.push({name,packed,bytes,count,dependencies,overrides,componentOverrides,layers:names(layers),combinedRedeclarations:bundle.combinedRedeclarations,triggerLibraries:bundle.triggerLibraries})
    console.log('Verified archive',name,bytes,'bytes')
    await fs.writeFile(work+'/receipt.json',JSON.stringify(report,null,2))
  }

  await build(dataName,dataLayers)
} finally { await context.dispose(); await sources.dispose() }
await verifyAndInstallData({work, dist, manifest, makeSources, api})
