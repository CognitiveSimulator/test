#requires -Version 7.4
# 校验评审数据和表格的对应关系，不运行战斗，也不改动正式 Schema。
$ErrorActionPreference = 'Stop'
$modules = Split-Path -Parent $PSScriptRoot
$docs = Join-Path $modules '../../docs'
& (Join-Path $modules 'validate.ps1') -Directory $PSScriptRoot

function Read-ReviewData([string]$FileName) {
    Get-Content -LiteralPath (Join-Path $PSScriptRoot $FileName) -Raw -Encoding utf8 |
        ConvertFrom-Json -AsHashtable -Depth 100
}

function Read-ReviewDocument([string]$FileName) {
    Get-Content -LiteralPath (Join-Path $docs $FileName) -Encoding utf8
}

# 只取图鉴中对应流派的表头字段，描述中可能有转义竖线。
$source = Read-ReviewDocument '01_英雄与技能全图鉴.md'
$kind = @{ '通用' = 'normal'; '充能' = 'charge'; '衍生' = 'derived' }
$schools = @(
    @{ original = '圣灵'; key = 'aegis'; prefix = 'A'; file = '11A_星盾技能设计表.md' }
    @{ original = '狂野'; key = 'summon'; prefix = 'B'; file = '11B_灵契技能设计表.md' }
)
$all = @((Read-ReviewData 'basic.json').skills)
if ($all.Count -ne 2 -or @($all | Where-Object {
    $_.school -ne 'arcane' -or $_.tier -ne 1 -or $_.kind -ne 'normal'
}).Count) { throw '通用卡须为两种白色普通牌' }
$main = Read-ReviewDocument '11_技能流派与技能羁绊.md'
foreach ($card in $all) {
    $code = $card.id.Split('.')[-1].ToUpperInvariant()
    $count = @{ C01 = 3; C02 = 2 }[$code]
    $row = "| $code | $($card.name) | $count | $($card.energyCost) / 普通 |"
    if (!$count -or !($main.Where({ $_.StartsWith($row) }))) { throw "开局表不匹配 $row" }
}

foreach ($school in $schools) {
    $originals = @{}
    $inside = $false
    foreach ($line in $source) {
        if ($line.StartsWith('### ')) { $inside = $line.StartsWith("### 【$($school.original)】") }
        if ($inside -and $line -match '^\| \*\*(.+?)\*\*[^|]*\| (\d)阶[^|]*\| (通用|充能|衍生) \|') {
            $originals[$Matches[1]] = @{ tier = [int]$Matches[2]; kind = $kind[$Matches[3]] }
        }
    }
    $cards = (Read-ReviewData "$($school.key).json").skills
    $all += $cards
    $byCode = @{}
    foreach ($card in $cards) { $byCode[$card.id.Split('.')[-1]] = $card }
    foreach ($line in (Read-ReviewDocument $school.file)) {
        if ($line -cnotmatch "^\| $($school.prefix)\d+ \|") { continue }
        $fields = $line.Split('|').Trim()
        $code, $name, $title, $cost = $fields[1..4]
        $card = $byCode[$code]
        $old = $originals[$name]
        if (!$card -or !$old) { throw "$code $name 缺少对应项或重复登记" }
        $cooldown = switch ($card.kind) {
            'charge' { "$($card.rechargeSeconds) s" }
            'normal' { '普通' }
            'derived' { '衍生' }
        }
        if ($card.school -cne $school.key -or $card.tier -ne $old.tier -or $card.kind -cne $old.kind -or
            $card.name -cne $title -or $cost -ne "$($card.energyCost) / $cooldown") {
            throw "$code $name 的流派、品级、类型、名称、能耗或回队时间不匹配"
        }
        $byCode.Remove($code)
        $originals.Remove($name)
    }
    if ($byCode.Count -or $originals.Count) { throw "$($school.file) 未覆盖全部原技能和配置" }
    Write-Output "$($school.original)已核对 $($cards.Count) 项。"
}

# 外层按流派索引，不冒充遗物或天赋。只用仓库原有的 Passive 子结构校验每重奖励。
$schema = Get-Content -LiteralPath (Join-Path $modules 'modules.schema.json') -Raw | ConvertFrom-Json -AsHashtable
$passiveSchema = @{
    '$schema' = $schema.'$schema'; '$defs' = $schema.'$defs'; '$ref' = '#/$defs/Passive'
} | ConvertTo-Json -Depth 100 -Compress
$bonds = Read-ReviewData 'rules/bonds.json'
foreach ($school in $schools) {
    $entries = $bonds[$school.key]
    if ($entries.Count -ne 4) { throw "$($school.key) 应有四重奖励" }
    foreach ($entry in $entries) {
        $body = ConvertTo-Json -InputObject $entry.passive -Depth 100 -Compress
        if (!(Test-Json -Json $body -Schema $passiveSchema)) { throw "被动不合法 $($entry.name)" }
    }
}
$tiers = 1..5 | ForEach-Object {
    $tier = $_
    $all.Where({ $_.tier -eq $tier -and $_.kind -ne 'derived' }).Count
}
Write-Output "两派四重被动结构均通过。白绿蓝紫橙非衍生牌数为 $($tiers -join '/')。"
