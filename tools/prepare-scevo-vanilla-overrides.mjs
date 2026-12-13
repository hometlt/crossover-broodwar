
import { createHash } from 'node:crypto'

import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const workspace = process.env.MODKIT_ROOT ?? 'C:/Projects/ModKit'
const mcp = path.resolve(workspace, 'modkit-core/apps/mcp')
const starcraft = path.resolve(process.env.MODKIT_BLIZZARD_ROOT ?? path.join(workspace, 'modkit-extensions-blizzard'), 'starcraft2')
const load = (folder, member) => import(pathToFileURL(path.join(folder, member)).href)
const [
  { Client, InMemoryTransport },
  { createHostMcpPort, createModkitMcpServer },
  { patchCatalogField },
  { parseDocumentInfo },
  { parseDocumentHeader },
] = await Promise.all([
  load(mcp, 'node_modules/@modelcontextprotocol/client/dist/index.mjs'),
  load(mcp, 'dist/index.js'),
  load(starcraft, 'dist/modules/data/services/editing/catalog-field-patch.js'),
  load(starcraft, 'dist/modules/mod/codecs/document-metadata/core/document-info.js'),
  load(starcraft, 'dist/modules/mod/codecs/document-metadata/core/document-header.js'),
])

const project = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const mods = path.dirname(project)
const [argument] = process.argv.slice(2)
if (!argument || process.argv.length !== 3) throw Error('Usage: node prepare-scevo-vanilla-overrides.mjs <new-work-directory-under-Game-Mods>')
const output = path.resolve(argument)
const relative = path.relative(mods, output)
assert(relative && !relative.startsWith('..') && !path.isAbsolute(relative), 'Work directory must be inside the game Mods directory')
const coreName = 'scevo-core.SC2Mod'
const multiName = 'scevo-multi.SC2Mod'
const core = path.join(output, coreName)
const multi = path.join(output, multiName)
const catalog = 'Base.SC2Data/GameData'
const ghosts = ['Ghost', 'GhostAlternate', 'GhostNova']
const gases = ['RawVespeneGeyserGas', 'RawRichVespeneGeyserGas']
const minerals = [
  'MineralFieldMinerals', 'MineralFieldMinerals750', 'MineralFieldMineralsOpaque', 'MineralFieldMineralsOpaque900',
  'HighYieldMineralFieldMinerals', 'HighYieldMineralFieldMinerals750',
]
const fieldActors = [
  'BattleStationMineralField', 'BattleStationMineralField750', 'LabMineralField', 'LabMineralField750',
  'MineralField', 'MineralField450', 'MineralField750', 'MineralFieldOpaque', 'MineralFieldOpaque900',
  'PurifierMineralField', 'PurifierMineralField750', 'PurifierRichMineralField', 'PurifierRichMineralField750',
  'RichMineralField', 'RichMineralField750',
]
const edits = [
  [core, 'SCBW/MineralFields.xml', 'CActorUnit', fieldActors, ['Macros', 'ModelAspectSets', 'SnapshotActor', 'On']],
  [core, 'ModelData.xml', 'CModel', ['CarryHighYieldMineralFieldMinerals', 'CarryMineralFieldMinerals'], ['Model']],
  [core, 'BehaviorData.xml', 'CBehaviorResource', gases, ['Capacity', 'Contents']],
  [multi, 'BehaviorData.xml', 'CBehaviorResource', [...minerals, ...gases], ['Capacity', 'Contents']],
  [multi, 'SC2Changes.xml', 'CUnit', ghosts, ['Speed']],
]


function removeOverrides(xml, type, ids, fields) {
  for (const id of ids) {
    for (const field of fields) {
      const edit = patchCatalogField(xml, type, id, field, null)
      assert(edit.changed, edit.reason ?? type + '/' + id + '.' + field)
      xml = edit.text
      // An unindexed local array can have several elements under the same field.
      for (;;) {
        const next = patchCatalogField(xml, type, id, field, null)
        if (!next.changed) break
        xml = next.text
      }
    }
  }
  return xml
}

await fs.mkdir(output, { recursive: true })
await fs.cp(path.join(project, 'mods', coreName), core, { recursive: true, errorOnExist: true, force: false })
await fs.cp(path.join(project, 'mods', multiName), multi, { recursive: true, errorOnExist: true, force: false })

const host = await createHostMcpPort({
  roots: [await fs.realpath(output)],
  extensions: [starcraft],
  allowEdits: true,
  trustExtensions: true,
  sharedModServer: false,
}, d => { if (d.severity === 'error') console.error(d.message) }, { subjectExecution: 'trusted-in-process' })
const app = createModkitMcpServer(host)
const client = new Client({name:'scevo-prepare',version:'1.0'})
const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
const changes = []
async function call(name,args) {
  const result=await client.callTool({name,arguments:args},{timeout:180000})
  const envelope=result.structuredContent ?? JSON.parse(result.content[0].text)
  if(result.isError || envelope.diagnostics?.some(d=>d.severity==='error'))
    throw Error(name + ': ' + JSON.stringify(envelope))
  return envelope.data
}
async function commit(handle,operationId,input){
  const plan=await call('modkit.propose_edit',{handle,operationId,input})
  assert(plan.planHandle,operationId)
  const prep=await call('modkit.prepare_edit',{planHandle:plan.planHandle})
  assert.equal(prep.state,'ready')
  assert(prep.authorization.granted && prep.authorization.scopeSatisfied)
  await call('modkit.commit_edit',{planHandle:plan.planHandle})
}
try {
  await Promise.all([app.server.connect(serverTransport),client.connect(clientTransport)])
  for (const [root,file,type,ids,fields] of edits) {
    const {handle}=await call('modkit.open_subject',{path:await fs.realpath(root)})
    try {
      const rel=catalog+'/'+file
      const before=await fs.readFile(path.join(root,rel))
      const text=removeOverrides(before.toString('utf8'),type,ids,fields)
      const document={path:rel,text,expectedSha256:createHash('sha256').update(before).digest('hex')}
      await commit(handle,'blizzard/sc2-mod-directory.write-documents',{documents:[document]})
      changes.push({file:path.relative(output,path.join(root,rel)).split(path.sep).join('/'),ids,fields})
      console.log('Modkit committed',path.basename(root),rel)
    } finally {await call('modkit.close_subject',{handle})}
  }
  const corePath='file:Mods/'+relative.split(path.sep).join('/')+'/'+coreName
  const oldCore=/file:Mods\/crossover-broodwar\/mods\/scevo-core\.SC2Mod$/iu
  const info=parseDocumentInfo(await fs.readFile(path.join(multi,'DocumentInfo'),'utf8'))
  const dependencies=info.root.children.find(n=>n.name==='Dependencies').children.map(n=>n.values[0])
  assert.deepEqual(parseDocumentHeader(await fs.readFile(path.join(multi,'DocumentHeader'))).dependencies,dependencies)
  assert.equal(dependencies.filter(d=>oldCore.test(d)).length,1)
  const updated=dependencies.map(d=>d.replace(oldCore,corePath))
  for(const file of ['DocumentInfo','DocumentHeader']){
    const {handle}=await call('modkit.open_subject',{path:await fs.realpath(path.join(multi,file))})
    try{await commit(handle,'edit.content',{dependencies:updated})}
    finally{await call('modkit.close_subject',{handle})}
  }
} finally {
  await client.close()
  await app.dispose()
  await host.close()
}
await fs.writeFile(path.join(output,'scevo-overrides.json'),JSON.stringify({mergeTarget:multi,changes},null,2)+'\n')
console.log(multi)
