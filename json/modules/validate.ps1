#requires -Version 7.4
param(
    [string]$Directory = (Join-Path $PSScriptRoot 'examples'),
    [switch]$ShowSkillTags
)

$ErrorActionPreference = 'Stop'
$schema = Join-Path $PSScriptRoot 'modules.schema.json'
. (Join-Path $PSScriptRoot 'schema-errors.ps1')
$files = @(Get-ChildItem -LiteralPath $Directory -Filter '*.json' -File | Sort-Object Name)
if (!$files.Count) { throw "$Directory 下没有可校验的 JSON 分片" }

function Assert-ModulePassive($def) {
    $id = $def.id
    $passive = $def.passive
    $locals = @{}
    foreach ($key in 'triggers', 'conversions') {
        foreach ($item in $passive[$key]) {
            if ($locals.ContainsKey($item.id)) { throw "$id 局部 ID 重复 $($item.id)" }
            $locals[$item.id] = $true
        }
    }

    $hasBudget = $false
    foreach ($mod in $passive.modifiers) {
        if ($mod.stat -ne 'triggerBudgetBonus') { continue }
        if ($hasBudget -or $def.rarity -ne 'mythic' -or $def.maxStacks -ne 1 -or
            $mod.op -ne 'flat' -or $mod.value -ne 1) {
            throw "$id 仅限 maxStacks=1 的神话遗物提供一条 triggerBudgetBonus flat +1"
        }
        $hasBudget = $true
    }

    # Schema 约束锁值范围，来源类型和同一被动的锁冲突在这里检查。
    $locks = @{}
    foreach ($rule in $passive.conversions) {
        if ($null -eq $rule.lockSourceTo) { continue }
        $source = $rule.source
        if ($source -eq 'maxHp' -and $rule.lockSourceTo -eq 1 -and !$def.heroId) {
            throw "$id 转化 $($rule.id) 的 maxHp.lockSourceTo=1 仅限角色天赋"
        }
        if ($locks.ContainsKey($source) -and $locks[$source] -ne $rule.lockSourceTo) {
            throw "$id 的 $source 存在不同的 lockSourceTo"
        }
        $locks[$source] = $rule.lockSourceTo
    }
}

# 先索引全部分片，允许跨文件前向引用。
$defs = [ordered]@{}
$origins = @{}
$heroes = @{}
foreach ($file in $files) {
    try {
        $json = [Text.UTF8Encoding]::new($false, $true).GetString([IO.File]::ReadAllBytes($file.FullName)).TrimStart([char]0xFEFF)
        if ([string]::IsNullOrWhiteSpace($json)) { throw '分片为空' }
        if (!(Test-Json -Json $json -SchemaFile $schema -ErrorAction SilentlyContinue)) {
            $details = @(Get-ModuleSchemaErrors -Json $json -SchemaPath $schema)
            throw "未通过 Schema 校验`n$($details -join "`n")"
        }
        $pack = ConvertFrom-Json -InputObject $json -AsHashtable -Depth 100
        foreach ($group in 'talents', 'skills', 'effects', 'relics', 'hexes') {
            foreach ($def in $pack[$group]) {
                $id = $def.id
                if ($id.Split(':')[0] -cne $pack.namespace) { throw "$id 与 namespace 不一致" }
                if ($defs.Contains($id)) { throw "定义 ID 重复 $id，已在 $($origins[$id]) 中声明" }
                if ($def.heroId) {
                    if ($heroes.ContainsKey($def.heroId)) { throw "$id 重复绑定角色 $($def.heroId)" }
                    $heroes[$def.heroId] = $id
                }
                if ($def.passive) { Assert-ModulePassive $def }
                $defs[$id] = $def
                $origins[$id] = $file.Name
            }
        }
    } catch { throw "[$($file.Name)] $($_.Exception.Message)" }
}

# 三种引用共用一张图。即使附带条件，也不能通过跨类型引用绕回当前路径。
$visited = @{}
function Assert-ModuleLinks($id, $path) {
    if ($visited[$id]) { return }
    if ($id -in $path) { throw "[$($origins[$id])] 引用环 $(($path + $id) -join ' → ')" }
    $def = $defs[$id]
    foreach ($owner in @($def) + $def.passive.triggers) {
        foreach ($effect in $owner.effects) {
            $ref = $effect.effectId ?? $effect.skillId
            if (!$ref) { continue }
            $target = $defs[$ref]
            if (!$target) { throw "[$($origins[$id])] $id 引用了不存在的定义 $ref" }
            if ($effect.type -eq 'castSkill' -and !$target.imitable) {
                throw "[$($origins[$id])] $id 的 castSkill 目标 $ref 必须允许复制"
            }
            if ($effect.type -eq 'enqueueDerived' -and $target.kind -ne 'derived') {
                throw "[$($origins[$id])] $id 的 enqueueDerived 目标 $ref 必须是衍生技能"
            }
            Assert-ModuleLinks $ref ($path + $id)
        }
    }
    $visited[$id] = $true
}
foreach ($id in $defs.Keys) { Assert-ModuleLinks $id @() }

# 先查环，再按实际调用上下文检查。范围动作会自行选敌，条件需按新目标判断。
function Test-ModuleConditions($conditions, $source, $targetKind, $path) {
    foreach ($condition in $conditions) {
        $missing = switch ($condition.type) {
            'targetStatus' { $targetKind -eq 'none' }
            'targetRank'   { $targetKind -eq 'none' }
            'sourceTag'    { $source -notin 'onWeaponHit', 'onDamageDealt', 'onKill', 'onSkillRemoved', 'onCast', 'queuedSkill', 'castSkill' }
            'skillSchool'  { $source -notin 'onDamageDealt', 'onKill', 'onSkillRemoved', 'onCast', 'queuedSkill', 'castSkill' }
        }
        if ($missing) { Write-Warning "$path.when 缺少 $($condition.type) 所需的上下文，条件恒假" }
    }
}

$checkedContexts = @{}
$calledBlocks = @{}
function Assert-ModuleActions($actions, $source, $targetKind, $unweightedKill, $path) {
    for ($i = 0; $i -lt $actions.Count; $i++) {
        $action = $actions[$i]
        $at = "$path.effects[$i] ($($action.type))"
        $needsSlot = $action.slots -eq 'others' -or $action.modifier.scope -eq 'selfSlot'
        if ($needsSlot -and $source -notin 'onCast', 'queuedSkill') {
            throw "$at 缺少来源槽 slotId，不能使用 slots=others 或 scope=selfSlot"
        }
        if ($unweightedKill -and $action.type -in 'growStat', 'heal') {
            throw "$at 击杀成长或回血要求 onKill 声明 useKillWeight=true"
        }
        $actionTarget = if ($action.target -is [System.Collections.IDictionary]) { 'enemy' } else { $targetKind }
        Test-ModuleConditions $action.when $source $actionTarget $at
        if ($action.target -eq 'eventTarget' -and $targetKind -ne 'enemy') {
            Write-Warning "$at 没有存活的 eventTarget，动作将跳过"
        }

        # enqueueDerived 在未来从队列独立点火。use 原地展开，显式复制则切换为无槽施法。
        if ($action.type -notin 'use', 'castSkill') { continue }
        $ref = $action.effectId ?? $action.skillId
        $nextSource = $source
        $nextTarget = $targetKind
        if ($action.type -eq 'castSkill') {
            $nextSource = 'castSkill'
            if ($defs[$ref].castAnchor -eq 'projectile') { $nextTarget = 'enemy' }
        } else {
            $calledBlocks[$ref] = $true
        }
        $key = "$ref|$nextSource|$nextTarget|$unweightedKill"
        if ($checkedContexts[$key]) { continue }
        Assert-ModuleActions $defs[$ref].effects $nextSource $nextTarget $unweightedKill "$at → [$($origins[$ref])] $ref"
        $checkedContexts[$key] = $true
    }
}

foreach ($id in $defs.Keys) {
    $def = $defs[$id]
    $path = "[$($origins[$id])] $id"
    if ($def.castAnchor) { Assert-ModuleActions $def.effects 'queuedSkill' 'enemy' $false $path }
    foreach ($trigger in $def.passive.triggers) {
        $source = $trigger.event
        $targetKind = switch ($source) {
            'onKill' { 'dead' }
            { $_ -in 'onCast', 'onWeaponHit', 'onDamageDealt', 'onPlayerHit', 'onPlayerDodge' } { 'enemy' }
            default { 'none' }
        }
        $entry = "$path.passive.triggers[$($trigger.id)] ($source)"
        Test-ModuleConditions $trigger.when $source $targetKind $entry
        $unweightedKill = $source -eq 'onKill' -and !$trigger.useKillWeight
        Assert-ModuleActions $trigger.effects $source $targetKind $unweightedKill $entry
    }
}

# 未被入口引用的共享块可能由带槽调用方使用，但块内显式复制一定重新建上下文。
foreach ($id in $defs.Keys) {
    if ($id -like '*:effect.*' -and !$calledBlocks[$id]) {
        Assert-ModuleActions $defs[$id].effects 'queuedSkill' 'enemy' $false "[$($origins[$id])] $id"
    }
}

# 按 06 §3.2 预览检索用标签。只沿 use 汇总，缓存块自身的标签，避免混入调用方身份。
function Get-ModuleSearchTags($id) {
    if ($tagCache.ContainsKey($id)) { return $tagCache[$id] }
    $def = $defs[$id]
    $tags = @(
        $def.tags
        foreach ($action in $def.effects) {
            if ($action.type -eq 'use') { Get-ModuleSearchTags $action.effectId }
            $action.damage.extraTags
            $action.damagePerStack.extraTags
            $action.tickDamage.extraTags
            if ($action.type -eq 'summon') { 'summon' }
            if ($action.type -eq 'applyStatus') {
                switch ($action.statusId) {
                    'bleed'  { 'physical', 'bleed', 'dot' }
                    'burn'   { 'magic', 'fire', 'burn', 'dot' }
                    'poison' { 'magic', 'venom', 'poison', 'dot' }
                }
            }
        }
    )
    $tagCache[$id] = @($tags | Where-Object { $_ } | Sort-Object -Unique)
    return $tagCache[$id]
}

if ($ShowSkillTags) {
    $tagCache = @{}
    foreach ($id in $defs.Keys) {
        if ($defs[$id].castAnchor) { Write-Output "$id  $((Get-ModuleSearchTags $id) -join ', ')" }
    }
}
Write-Output "校验通过，共 $($files.Count) 个分片，$($defs.Count) 个定义。"
