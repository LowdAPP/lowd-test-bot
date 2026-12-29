// `--pedido` antes da app: pedido de teste com passos, em vez de aviso de versão.
const args = process.argv.slice(2);
const request = args[0] === '--pedido';
const [app, ...words] = request ? args.slice(1) : args;
const response = await fetch(`http://127.0.0.1:${process.env.PORT ?? 4791}/announce`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ app, text: words.join(' '), request })
});
console.log(await response.text());
if (!response.ok) process.exitCode = 1;
