import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { constants } from 'node:fs'
import fs from 'node:fs/promises'
import path from 'node:path'

const namespaceByFile = {
  'MineralFields.xml': 'Actor',
  'ModelData.xml': 'Model',
  'BehaviorData.xml': 'Behavior',
  'SC2Changes.xml': 'Unit',
}

export async function verifyAndInstallData({work, dist, manifest, makeSources, api}) {
  const name = 'scevo-multi.SC2Mod'
  const packed = path.join(work, name)
  const {openMpqFile, parseDocumentInfo, writeDocumentInfo, replaceDocumentHeaderDependencies} = api
  const deps = ['file:Mods/VoidMulti.SC2Mod']
  const stock = path.join(work, 'audit-stock.SC2Mod')
  const merged = path.join(work, 'audit-merged.SC2Mod')
  const archive = await openMpqFile(packed, {maxArchiveBytes: 16 << 20, maxEntries: 20000, maxEntryBytes: 128 << 20})
  try {
    const info = parseDocumentInfo(new TextDecoder().decode(await archive.read('DocumentInfo')))
    info.root.children = [
      ...info.root.children.filter(node => node.name !== 'Dependencies'),
      {name: 'Dependencies', values: [], children: deps.map(dep => ({name: 'Value', values: [dep], children: []}))},
    ]
    const metadata = {
      DocumentInfo: writeDocumentInfo(info),
      DocumentHeader: replaceDocumentHeaderDependencies(await archive.read('DocumentHeader'), deps),
    }
    for (const dir of [stock, merged]) {
      await fs.mkdir(dir)
      for (const [file, bytes] of Object.entries(metadata)) await fs.writeFile(path.join(dir, file), bytes)
    }
    for (const entry of archive.entries) {
      const relative = entry.path.replaceAll('\\', '/')
      if (!/^(?:ComponentList\.SC2Components|Base\.SC2Data\/GameData(?:\.xml|\/.*\.xml))$/i.test(relative)) continue
      const output = path.resolve(merged, relative)
      assert.ok(output.startsWith(path.resolve(merged) + path.sep), entry.path)
      await fs.mkdir(path.dirname(output), {recursive: true})
      await fs.writeFile(output, await archive.read(entry.path), {flag: 'wx'})
    }
  } finally {
    await archive.close()
  }

  const records = new Map()
  for (const change of manifest.changes) {
    const namespace = namespaceByFile[path.basename(change.file)]
    assert.ok(namespace, change.file)
    for (const entityId of change.ids) {
      const key = namespace + '/' + entityId
      if (!records.has(key)) records.set(key, {namespace, entityId, fields: new Set()})
      for (const field of change.fields) records.get(key).fields.add(field)
    }
  }
  const refs = [...records.values()].map(({namespace, entityId}) => ({namespace, entityId}))
  assert.ok(refs.length)
  const sources = makeSources()
  const query = async target => {
    const context = await sources.openModContext({schemaVersion: 1, target: target.replaceAll('\\', '/'), locales: ['enUS']})
    try {
      assert.deepEqual(context.unresolved, [])
      const layers = context.layers.map(layer => path.basename(layer.sourcePath).toLowerCase())
      assert.deepEqual(layers, ['core.sc2mod', 'liberty.sc2mod', 'swarm.sc2mod', 'void.sc2mod', 'voidmulti.sc2mod', path.basename(target).toLowerCase()])
      const {entities} = await context.query({kind: 'data.entities', refs})
      return new Map(entities.map(entity => [entity.namespace + '/' + entity.entityId, entity]))
    } finally {
      await context.dispose()
    }
  }
  let expected, actual
  try {
    expected = await query(stock)
    actual = await query(merged)
  } finally {
    await sources.dispose()
  }
  const comparisons = []
  for (const [key, {fields}] of records) {
    assert.ok(expected.has(key) && actual.has(key), key)
    for (const field of fields) {
      const baseline = expected.get(key).fields[field] ?? null
      const result = actual.get(key).fields[field] ?? null
      comparisons.push({key, field, baseline, result})
    }
  }
  await fs.writeFile(path.join(work, 'stock-fields.json'), JSON.stringify(comparisons, null, 2))
  for (const {key, field, baseline, result} of comparisons) assert.deepEqual(result, baseline, key + '.' + field)
  console.log('Matched VoidMulti fields', comparisons.length)

  const receiptPath = path.join(work, 'receipt.json')
  const receipt = JSON.parse(await fs.readFile(receiptPath, 'utf8'))
  const hash = bytes => createHash('sha256').update(bytes).digest('hex')
  const candidate = await fs.readFile(packed)
  assert.equal(candidate.length, receipt.outputs.find(output => output.name === name).bytes)
  const destination = path.join(dist, name)
  const backup = path.join(work, 'previous-' + name)
  const pending = path.join(dist, '.' + path.basename(work) + '-' + name + '.tmp')
  await fs.copyFile(destination, backup, constants.COPYFILE_EXCL)
  await fs.copyFile(packed, pending, constants.COPYFILE_EXCL)
  assert.equal(hash(await fs.readFile(pending)), hash(candidate))
  await fs.rename(pending, destination)
  assert.equal(hash(await fs.readFile(destination)), hash(candidate))
  receipt.installed = {destination, backup, sha256: hash(candidate), checkedStockFields: comparisons.length}
  await fs.writeFile(receiptPath, JSON.stringify(receipt, null, 2))
  console.log('Installed verified data mod', destination, candidate.length, 'bytes')
}
