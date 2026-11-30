# crossover-broodwar

Распакованные моды SC: Evo Complete (Brood War в SC2, Battle.net) для доработки. Последняя версия по номеру мода на Battle.net —
**SC: Evo Complete - BW Rebalanced** (266565, v2.62); PTR (256729) и «SC: Evo CompIete» (254383) старше и на ней не нужны.

| Папка | Источник (`Mods/downloaded-eu`) | Что |
| --- | --- | --- |
| `mods/scevo-balance.SC2Mod` | `SC Evo Compete 266565 v2.62` | баланс BW-против-BW и BW-против-SC2 поверх SC: Evo Complete (GameData: юниты, оружие, эффекты, строки) |
| `mods/scevo-extension.SC2Mod` | `dep-SC_ Evo Complete` (246488 v1.19) | расширение SC: Evo Complete: `LibBWVS`, интерфейс, звуки, значки достижений |
| `mods/scevo-observer.SC2Mod` | `dep-SC_ Evo Observer Mod` | режим наблюдателя |
| `mods/scevo-multi.SC2Mod` | `dep-SCEvo_Multi` | мультиплеерная часть: данные поверх `VoidMulti` |
| `mods/scevo-core.SC2Mod` | `dep-SCEvo_Core` | ядро: данные трёх рас Brood War, триггеры, лобби |
| `assets/scevo-assets.SC2Mod` | `dep-SCEvo_Assets` | общие ассеты, связывает четыре мода ассетов по расам |
| `assets/scevo-assets-localized.SC2Mod` | `dep-SCEvo_LocalizedAssets_Public` | локализованные ассеты (144 МБ) |
| `assets/scevo-assets-protoss.SC2Mod` | `dep-SCEvo_ProtossAssets_Open` | ассеты протоссов (333 МБ) |
| `assets/scevo-assets-terran.SC2Mod` | `dep-SCEvo_TerranAssets_Open` | ассеты терранов (338 МБ) |
| `assets/scevo-assets-zerg.SC2Mod` | `dep-SCEvo_ZergAssets_Open` | ассеты зергов (265 МБ) |

## Цепочка зависимостей

```
scevo-balance → scevo-extension → scevo-multi    → VoidMulti, scevo-core
                                → scevo-observer → VoidMulti, scevo-core
scevo-core → Void, scevo-assets → scevo-assets-{localized,protoss,terran,zerg}
```

## Файлы

Файлы архивов записаны без изменений (служебные `(listfile)` и `(attributes)` MPQ не переносятся). Изменены только пути
`file:` в зависимостях: в `DocumentInfo` и в бинарном `DocumentHeader` каждого мода они указывают на соседние папки
(`file:Mods/crossover-broodwar/mods/scevo-core.SC2Mod` и т. д.). Часть `bnet:` и ссылки на `Mods/Void.SC2Mod` /
`Mods/VoidMulti.SC2Mod` не менялись. Исторический скрипт распаковки и карта переноса перечислены в [handoff](HANDOFF.md).

Для пересборки `dist/scevo-assets.SC2Mod` из пяти исходных пакетов запустите `node --max-old-space-size=8192 tools/build-assets.mjs`. Сжатый архив использует общий `crossover-library/dist/RTSShared.SC2Mod`; сверка файлов и исключённых ресурсов записывается в `dist/scevo-assets.build.json`.

## Подготовка данных для сборки с ресурсами VoidMulti

Запусти сборку данных из каталога проекта. Для временных файлов сборки используется `E:/MKTEMP`. Другой каталог можно задать через `SCEVO_WORK_ROOT`.

```powershell
node --max-old-space-size=8192 tools/build-dist.mjs
```

Скрипт создаёт рабочие копии `scevo-core` и `scevo-multi`, применяет правки через Modkit и объединяет копии в порядке `core → multi`. Перед подменой `dist/scevo-multi.SC2Mod` он сверяет содержимое MPQ и эффективные значения целевых полей с VoidMulti. Отчёт `receipt.json`, результаты сверки `stock-fields.json` и предыдущая версия пакета сохраняются во временном каталоге сборки. Пакет с ассетами используется как зависимость.

Из рабочих копий удаляются правки моделей и акторов стандартных минералов, включая переносимые кристаллы, поля `Capacity` и `Contents` стандартных минералов и гейзеров и поле `Speed` у `Ghost`, `GhostAlternate` и `GhostNova`. Эти значения наследуются от VoidMulti. Скорость добычи газа и модель гейзера остаются настройками SCEvo.
