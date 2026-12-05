import "./App.css";
import PokemonList from "./components/PokemonList";

function App() {
  return (
    <div className="arena">
      <PokemonList user={"current"} />
      <div className="arena-vs">VS</div>
      <PokemonList user={"opponent"} />
    </div>
  );
}

export default App;
