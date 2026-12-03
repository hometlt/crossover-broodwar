# SCEvo dist — 30.11.2026

Рабочий проект находится в `F:/GAMES/Blizzard/StarCraft II/Mods/crossover-broodwar`. Локальная история хранит сборочные скрипты и документацию. Исходные папки `assets/` и `mods/` и установленные архивы `dist/` остаются локальными игровыми данными.

| Установленный пакет | Байты | SHA-256 |
| --- | ---: | --- |
| `dist/scevo-multi.SC2Mod` | 3 143 053 | `df569ae9b140feb539dff5788e77d0dfbefffecd28b80d46191bff625972ec00` |
| `dist/scevo-assets.SC2Mod` | 563 967 335 | `5defb5bea0107d897b6b19ad0a7675fdb8220d5302195ab6fd3162d9f470c1ef` |
| `../crossover-library/dist/RTSShared.SC2Mod` | 202 498 423 | `8d65be4764e657e5871b3e5a4508118e3d6208fc9730be1d74f5803af8f4d559` |

Пакет данных зависит от VoidMulti и локального `dist/scevo-assets.SC2Mod`. Актуальный пакет ассетов зависит от RTSShared. Версия ассетов на 564 080 122 байта из отчёта 22.11 предшествовала сборке с RTSShared. Для актуального пакета отчёт находится в `dist/scevo-assets.build.json`.

## Воспроизведение

Из каталога проекта на машине с установленным SC2 и собранными расширениями Modkit:

```powershell
$env:SCEVO_WORK_ROOT = 'E:/MKTEMP'
node --max-old-space-size=8192 tools/build-assets.mjs
node --max-old-space-size=8192 tools/build-dist.mjs
```

Сборка ассетов читает пять локальных исходных ассет-модов и установленный RTSShared с его `RTSShared.build.json`. Более поздний `tools/build-assets.mjs` остаётся в постоянном рабочем дереве. Он импортирует `tools/pack-mpq.mjs` и `tools/limit-unit-textures.mjs` из соседнего `crossover-allraces`. Для воспроизведения только из Git владельцам предстоит зафиксировать эти три файла. Сборка данных использует Modkit и `mpqcli.exe` из `C:/MODDING/references/VovanSC2GameToolkit/tools/mpqcli/`.

Правки делаются через Modkit на копиях `scevo-core` и `scevo-multi` внутри игрового `Mods`. Для продолжения со своей уже подготовленной копией передайте её каталог первым аргументом `build-dist.mjs`. Перед установкой проверяются все файлы MPQ и эффективные значения правок. В прогоне 22.11 прочитан 191 файл, а 81 поле совпало с VoidMulti. Стандартные запасы минералов восстановлены до 1800/900, газа до 2250, скорость трёх вариантов Ghost до 2,75. Проверка каталогов от 30.11 ограничена открытием архивов, подсчётом записей, зависимостями и SHA. Игру и скрытый редактор для актуальной пары на эту дату не запускали.

## Перенос и очистка

[Каталог сохранения Brood War](<C:/Projects/ModKit/.temp/Owners/crossover-broodwar/retained/finalization-20261130>) содержит побайтно сверенные исторические записи, включая прежний SC2Mod для отката. Этот архив повторно открыт через штатный MPQ-инструмент. `manifest.json` связывает исходные и новые пути, размеры, SHA-256 и причины сохранения. Сам каталог игнорируется Git.

- `data-build-receipt.json` и `stock-fields.json` — проверка архива и эффективных полей.
- `previous-scevo-multi.SC2Mod` — точный архив данных для отката к версии до правок.
- `voidmulti-vs-scevo.json`, `installed-textures-20261122.json`, `dist-validation-20261121.json` — аудит исходного SCEvo и результаты для прежних архивов.
- `frame-compare-contact.png` и `frame-compare-game-report.json` — исходный игровой прогон сравнения трёх вариантов DDS, отдельный от проверки актуального dist.
- `g-to-e-20261122.json` — исторический манифест переноса `G:/MKTEMP` на E:.
- `unpack-scevo.mjs` — историческая команда извлечения уже установленных исходных папок из `Mods/downloaded-eu` (без аргумента сухой прогон, аргумент `apply` извлекает отсутствующие папки).

После переноса можно очистить только относящиеся к SCEvo каталоги `E:/MKTEMP/scevo-merge-xOEZ6S`, `E:/MKTEMP/G-relocated-20261122/scevo-1024-release-20261122`, `E:/MKTEMP/G-relocated-20261122/scevo-dist-20261121-191904`, `E:/MKTEMP/scevo-assets-build-XwSyA1`, `C:/MKTEMP/MCP/scevo-dist-20261121-191904` и `F:/MKTEMP/MCP/fc-max`. Старые распакованные пакеты, кэши, сборочные копии и тестовые архивы в этих каталогах не являются входами текущей сборки. Каталог `G-relocated-20261122` также содержит отдельную работу AllRaces, решение по которой остаётся за её владельцем.
