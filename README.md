# Linear Dashboard per Herdr

Le issue assegnate a te e le menzioni di Linear in un pannello di [Herdr Desktop](https://herdr.dev). Il mod legge i dati tramite l’API ufficiale di Linear.

## Installazione

Servono **Herdr Desktop** e **Python 3**. Apri Herdr almeno una volta per creare la sua cartella di configurazione. Poi copia questo comando nel Terminale:

```sh
git clone https://github.com/Morduk95-Debug/herdr-linear.git && python3 herdr-linear/install.py
```

Se preferisci scaricare lo ZIP, usa **Code → Download ZIP** su GitHub, estrailo e lancia `python3 install.py` dalla cartella estratta.

Nella palette di Herdr cerca **Linear · Issue e menzioni**. In [Omarchy Workspace](https://github.com/Morduk95-Debug/herdr-omarchy-workspace) puoi aprire il pannello anche dal pulsante **Linear** nella barra.

## Collegamento a Linear

1. Nel pannello scegli **Impostazioni Linear** e crea una chiave API personale con permesso **Read**. Una chiave limitata ad alcuni team mostrerà le issue e le menzioni accessibili a quei team. [Impostazioni account Linear](https://linear.app/settings/account/security)
2. Su macOS seleziona **Salva nel Portachiavi**. Incolla la chiave nella richiesta password del terminale e premi Invio. Il terminale non visualizza i caratteri mentre li inserisci.
3. Riapri il pannello e premi **Aggiorna**. Sugli altri sistemi puoi avviare Herdr con la variabile `LINEAR_API_KEY` impostata nel suo ambiente.

Puoi salvare la chiave nel Portachiavi anche dal Terminale:

```sh
security add-generic-password -U -a linear -s dev.herdr.linear-dashboard -w
```

## Come si usa

| Controllo | Cosa fa |
| --- | --- |
| **Assegnate** | Mostra le issue aperte assegnate a te, divise per progetto. Ordina per **Urgenza**, **Etichetta** o **Scadenza**. |
| **Progetti** | Metti o togli la spunta ai progetti da mostrare. Puoi includere anche **Senza progetto**. **Mostra tutti** ripristina la vista completa. |
| **Menzioni** | Mostra le notifiche in cui sei stato menzionato. **Solo da leggere** seleziona quelle non lette. |
| **Cerca nel pannello** | Cerca per titolo, identificativo, progetto o etichetta nelle issue e per titolo, autore o testo nelle menzioni. |
| **Aggiorna** | Ricarica i dati da Linear. |

Le spunte vengono salvate sul computer per il tuo account Linear. La barra usa la stessa selezione per mostrare le **tre issue più urgenti**. L’ultima menzione da leggere resta visibile anche quando nascondi dei progetti. Clicca una voce della barra per aprirne il dettaglio.

Il mod accede a Linear in sola lettura. Per cambiare lo stato di un’issue o segnare una menzione come letta, usa **Apri in Linear**.

## Aggiornamento

Dalla cartella clonata esegui:

```sh
git pull --ff-only
python3 install.py
```

La chiave resta nel Portachiavi e la selezione dei progetti resta in Herdr.

## Barra in un altro layout

Aggiungi questo blocco alla riga superiore del tuo layout Herdr:

```json
{
  "id": "linear",
  "type": "block",
  "size": { "px": 0 },
  "window_drag": true,
  "content": {
    "mod": "linear-dashboard",
    "props": { "bar": true, "block": "linear" }
  }
}
```

Per eseguire i test di sviluppo usa `npm test`.
