// Build fixture input from the checked-in catalog. No user input or campaign files.
const {readFileSync}=require("node:fs");
const {join}=require("node:path");
const ts=require("typescript");
const yaml=require("yaml");
const definitions=require("../lib/template-packs.json");
function load(name) {
  const source=readFileSync(join(__dirname,"../lib",name+".ts"),"utf8");
  const exports={};
  const js=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  new Function("exports","require",js)(exports,spec=>{
    if(spec!=="@/lib/game-pack-branding")throw Error("Unexpected dependency");
    return load("game-pack-branding");
  });
  return exports;
}
const templates=load("templates");
const marker="CAMPAIGNREPO_M5_NAME";
const packs={};
for(const game of templates.gameTypes) {
  const files={
    "README.md":templates.repoReadme(marker,game),
    "wiki/campaign.yaml":templates.campaignYaml(marker,game),
    "wiki/pages/.gitkeep":"","wiki/search/index.json":"[]\n",
    "wiki/media/.gitkeep":"","wiki/media/media.json":"{}\n","wiki/imports/characters/.gitkeep":""
  };
  const serialize=p=>"---\n"+yaml.stringify(p.frontmatter).trim()+"\n---\n\n"+p.body.trimStart();
  for(const def of definitions[game]||definitions.Custom) {
    files["wiki/templates/"+templates.templateDirName(game)+"/"+def.slug+".md"]=serialize(def);
  }
  for(const p of templates.starterPages(marker))files["wiki/pages/"+p.slug+".md"]=serialize(p);
  files.$starters=Object.fromEntries(["default","npc","character","location","organization","species","item","lore","spell","religion","vehicle"]
    .map(kind=>[kind,templates.starterBody(marker,kind,game)]));
  packs[game]=files;
}
process.stdout.write(JSON.stringify(packs));
